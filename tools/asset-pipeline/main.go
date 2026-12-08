package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

type MapEntry struct {
	Key  string `json:"key"`
	Path string `json:"path"`
}
type SpriteEntry struct {
	Key         string `json:"key"`
	Image       string `json:"image"`
	Meta        string `json:"meta,omitempty"`
	FrameWidth  int    `json:"frameWidth,omitempty"`
	FrameHeight int    `json:"frameHeight,omitempty"`
}
type ImageEntry struct {
	Key  string `json:"key"`
	Path string `json:"path"`
}
type SpriteMeta struct {
	FrameWidth  int `json:"frameWidth"`
	FrameHeight int `json:"frameHeight"`
}
type Manifest struct {
	Generated string        `json:"generated"`
	Maps      []MapEntry    `json:"maps"`
	Sprites   []SpriteEntry `json:"sprites"`
	Images    []ImageEntry  `json:"images"`
}

func slash(p string) string { return filepath.ToSlash(p) }
func keyFor(rel string) string {
	return strings.TrimSuffix(slash(rel), filepath.Ext(rel))
}
func isImage(ext string) bool {
	switch strings.ToLower(ext) {
	case ".png", ".jpg", ".jpeg", ".webp", ".gif":
		return true
	default:
		return false
	}
}
func exists(path string) bool { _, err := os.Stat(path); return err == nil }

func buildManifest(root string) (Manifest, error) {
	manifest := Manifest{
		Generated: time.Now().UTC().Format(time.RFC3339),
		Maps:      []MapEntry{},
		Sprites:   []SpriteEntry{},
		Images:    []ImageEntry{},
	}
	keys := map[string]string{}
	addKey := func(key, path string) error {
		if previous, ok := keys[key]; ok {
			return fmt.Errorf("duplicate asset key %q for %s and %s", key, previous, path)
		}
		keys[key] = path
		return nil
	}

	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		rel = slash(rel)
		ext := strings.ToLower(filepath.Ext(path))
		if ext == ".tmj" {
			key := keyFor(rel)
			if err := addKey("map:"+key, rel); err != nil {
				return err
			}
			manifest.Maps = append(manifest.Maps, MapEntry{Key: key, Path: rel})
			return nil
		}
		if !isImage(ext) {
			return nil
		}
		key := keyFor(rel)
		metaRel := strings.TrimSuffix(rel, filepath.Ext(rel)) + ".json"
		metaPath := filepath.Join(root, filepath.FromSlash(metaRel))
		if strings.HasPrefix(rel, "sprites/") && exists(metaPath) {
			if err := addKey("sprite:"+key, rel); err != nil {
				return err
			}
			entry := SpriteEntry{Key: key, Image: rel, Meta: metaRel}
			data, readErr := os.ReadFile(metaPath)
			if readErr != nil {
				return readErr
			}
			var meta SpriteMeta
			if err := json.Unmarshal(data, &meta); err != nil {
				return fmt.Errorf("invalid sprite metadata %s: %w", metaRel, err)
			}
			entry.FrameWidth, entry.FrameHeight = meta.FrameWidth, meta.FrameHeight
			manifest.Sprites = append(manifest.Sprites, entry)
		} else {
			if err := addKey("image:"+key, rel); err != nil {
				return err
			}
			manifest.Images = append(manifest.Images, ImageEntry{Key: key, Path: rel})
		}
		return nil
	})
	if err != nil {
		return Manifest{}, err
	}
	sort.Slice(manifest.Maps, func(i, j int) bool { return manifest.Maps[i].Key < manifest.Maps[j].Key })
	sort.Slice(manifest.Sprites, func(i, j int) bool { return manifest.Sprites[i].Key < manifest.Sprites[j].Key })
	sort.Slice(manifest.Images, func(i, j int) bool { return manifest.Images[i].Key < manifest.Images[j].Key })
	return manifest, nil
}

func main() {
	assets := flag.String("assets", "../../public/assets", "asset root directory")
	out := flag.String("out", "../../public/assets/manifest.json", "manifest output file")
	flag.Parse()
	if strings.TrimSpace(*assets) == "" || strings.TrimSpace(*out) == "" {
		panic(errors.New("assets and out paths are required"))
	}
	manifest, err := buildManifest(*assets)
	if err != nil {
		panic(err)
	}
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		panic(err)
	}
	if err := os.MkdirAll(filepath.Dir(*out), 0o755); err != nil {
		panic(err)
	}
	if err := os.WriteFile(*out, append(data, '\n'), 0o644); err != nil {
		panic(err)
	}
	fmt.Printf("Manifest generated: %d maps, %d sprites, %d images -> %s\n", len(manifest.Maps), len(manifest.Sprites), len(manifest.Images), *out)
}

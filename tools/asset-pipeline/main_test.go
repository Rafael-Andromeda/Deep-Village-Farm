package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestBuildManifestDiscoversMapsSpritesAndImages(t *testing.T) {
	root := t.TempDir()
	for _, rel := range []string{"maps/village/map.tmj", "sprites/player/idle.png", "sprites/player/idle.json", "ui/hoe.png"} {
		path := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		content := []byte("{}")
		if filepath.Ext(rel) == ".png" {
			content = []byte("fake-png")
		}
		if err := os.WriteFile(path, content, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	meta := filepath.Join(root, "sprites/player/idle.json")
	if err := os.WriteFile(meta, []byte(`{"frameWidth":16,"frameHeight":24}`), 0o644); err != nil {
		t.Fatal(err)
	}
	manifest, err := buildManifest(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(manifest.Maps) != 1 || len(manifest.Sprites) != 1 || len(manifest.Images) != 1 {
		t.Fatalf("unexpected counts: maps=%d sprites=%d images=%d", len(manifest.Maps), len(manifest.Sprites), len(manifest.Images))
	}
	if manifest.Sprites[0].FrameWidth != 16 || manifest.Sprites[0].FrameHeight != 24 {
		t.Fatalf("sprite dimensions not read from sidecar: %+v", manifest.Sprites[0])
	}
}

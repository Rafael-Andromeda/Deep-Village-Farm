#!/usr/bin/env python3
"""Convert Aseprite .ase/.aseprite files to horizontal PNG sheets + JSON metadata.
Uses the documented binary chunk format; source files are never modified.
"""
from __future__ import annotations
import argparse, json, struct, zlib
from pathlib import Path
from PIL import Image

MAGIC_FILE=0xA5E0
MAGIC_FRAME=0xF1FA

def read_string(buf, off):
    n=struct.unpack_from('<H',buf,off)[0]
    return buf[off+2:off+2+n].decode('utf-8',errors='replace'), off+2+n

def parse(path: Path):
    data=path.read_bytes()
    size,magic,frames,width,height,depth=struct.unpack_from('<IHHHHH',data,0)
    if magic != MAGIC_FILE or depth not in (32,):
        raise ValueError(f'{path}: unsupported Aseprite header (magic={magic:#x}, depth={depth})')
    layers=[]; tags=[]; rendered=[]; durations=[]; frame_meta=[]; offset=128
    for fi in range(frames):
        fsize,fmagic,old_count,duration=struct.unpack_from('<IHHH',data,offset)
        if fmagic != MAGIC_FRAME: raise ValueError(f'{path}: invalid frame {fi}')
        count=struct.unpack_from('<I',data,offset+12)[0] or old_count
        pos=offset+16; cels=[]; linked=[]
        for _ in range(count):
            csize,ctype=struct.unpack_from('<IH',data,pos); b=pos+6; end=pos+csize
            if ctype==0x2004: # layer
                flags,lt,child,w,h,blend,opacity=struct.unpack_from('<HHHHHHB',data,b)
                name,_=read_string(data,b+16)
                while len(layers)<=len(layers): break
                layers.append({'name':name,'visible':bool(flags&1),'opacity':opacity})
            elif ctype==0x2018: # tags
                n=struct.unpack_from('<H',data,b)[0]; q=b+10
                for _t in range(n):
                    frm,to,dire,repeat=struct.unpack_from('<HHBH',data,q); q+=7
                    q+=6  # reserved
                    r,g,bl=struct.unpack_from('<BBB',data,q); q+=3
                    q+=1  # extra byte
                    name,q=read_string(data,q)
                    tags.append({'name':name,'from':frm,'to':to,'direction':dire,'repeat':repeat})
            elif ctype==0x2005: # cel
                layer,x,y,op,ct=struct.unpack_from('<HhhBH',data,b)
                zindex=struct.unpack_from('<h',data,b+12)[0]
                if ct in (0,2):
                    cw,ch=struct.unpack_from('<HH',data,b+16)
                    raw=data[b+20:end] if ct==0 else zlib.decompress(data[b+20:end])
                    if len(raw)!=cw*ch*4: raise ValueError(f'{path}: bad cel pixel length frame {fi}')
                    im=Image.frombytes('RGBA',(cw,ch),raw)
                    if op!=255:
                        alpha=im.getchannel('A').point(lambda a:a*op//255); im.putalpha(alpha)
                    cels.append((layer,x,y,zindex,im))
                elif ct==1:
                    linked.append((layer,struct.unpack_from('<H',data,b+16)[0],x,y,zindex,op))
            pos=end
        # Resolve linked cels against earlier frames.
        for layer,ref,x,y,z,op in linked:
            if ref>=len(rendered): raise ValueError(f'{path}: invalid linked cel reference')
            prior=rendered[ref].get(layer)
            if prior is not None:
                im=prior.copy()
                if op!=255: im.putalpha(im.getchannel('A').point(lambda a:a*op//255))
                cels.append((layer,x,y,z,im))
        canvas=Image.new('RGBA',(width,height),(0,0,0,0)); cel_map={}
        for layer,x,y,z,im in sorted(cels,key=lambda c:c[3]):
            cel_map[layer]=im.copy()
            if layer < len(layers) and layers[layer]['visible']:
                canvas.alpha_composite(im,(x,y))
        rendered.append(cel_map); durations.append(duration or 100)
        frame_meta.append({'index':fi,'durationMs':duration or 100})
        # Store composited frame; later linked cels resolve from cel_map.
        rendered[-1]=cel_map
        if fi==0: first=canvas
        if 'frames_out' not in locals(): frames_out=[]
        frames_out.append(canvas)
        offset+=fsize
    sheet=Image.new('RGBA',(width*frames,height),(0,0,0,0))
    for i,im in enumerate(frames_out): sheet.alpha_composite(im,(i*width,0))
    return sheet, {'source':path.name,'frameWidth':width,'frameHeight':height,'frameCount':frames,
                   'durations':durations,'frames':frame_meta,'tags':tags,'layout':'horizontal'}

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('--input',required=True); ap.add_argument('--out',required=True)
    args=ap.parse_args(); src=Path(args.input); out=Path(args.out); out.mkdir(parents=True,exist_ok=True)
    count=0
    for path in sorted(src.rglob('*.aseprite'))+sorted(src.rglob('*.ase')):
        sheet,meta=parse(path); stem=path.stem.lower().replace(' ','-')
        png=out/(stem+'.png'); js=out/(stem+'.json')
        sheet.save(png,optimize=True); js.write_text(json.dumps(meta,indent=2),encoding='utf-8')
        print(f'{path.name}: {meta["frameCount"]} frames {meta["frameWidth"]}x{meta["frameHeight"]} -> {png}')
        count+=1
    if not count: raise SystemExit('No .aseprite/.ase files found')
if __name__=='__main__': main()

#!/usr/bin/env python3
"""
Adaugă colecții de ilustrații în Cookbook. Pentru o colecție nouă: pune PNG-urile și manifest.json în
assets/cookbook/<colecție>/, apoi rulează `python3 scripts/cookbook_art.py` (are nevoie de Pillow).
Manifest: { "recipes": [{ "recipeId", "title", "category", "image", "sourceIds"? }] }; `sourceIds`: alte ID-uri ale aceleiași rețete;
`collectionGroup`: grupul din galerie, când categoria din manifest nu e cea din Ora (atunci titlul se potrivește în orice categorie). Fișierele originale nu se modifică.
Generează miniaturile, src/domain/recipeArtIndex.ts și src/ui/recipeArtFiles.ts.
"""
import json, pathlib, sys
from PIL import Image

root = pathlib.Path(__file__).resolve().parent.parent
index, files, seen = [], [], set()
for man in sorted((root / 'assets/cookbook').glob('*/manifest.json')):
    d = man.parent
    (d / 'thumbs').mkdir(exist_ok=True)
    for r in sorted(json.loads(man.read_text('utf8'))['recipes'], key=lambda r: r['title']):
        key, name = r['recipeId'], pathlib.Path(r['image']).name
        if key in seen: sys.exit(f'ID dublat: {key}')
        if not (d / name).exists(): sys.exit(f'Lipsește {d.name}/{name}')
        seen.add(key)
        im = Image.open(d / name).convert('RGBA')
        x0, y0, x1, y1 = im.getchannel('A').point(lambda a: 255 if a > 200 else 0).getbbox()
        im.resize((176, round(176 * im.height / im.width)), Image.LANCZOS).save(d / 'thumbs' / name, optimize=True)
        item = {'key': key, 'title': r['title'], 'category': r.get('category')}
        also = [x for x in r.get('sourceIds', []) if x != key]
        if also: item['also'] = also
        if r.get('collectionGroup'): item['group'] = r['collectionGroup']
        index.append(item)
        rel = f'../../assets/cookbook/{d.name}'
        files.append(f"  '{key}': {{ full: require('{rel}/{name}'), thumb: require('{rel}/thumbs/{name}'), top: {y0 / im.height:.3f}, bottom: {y1 / im.height:.3f} }},")
note = '/** Generat de scripts/cookbook_art.py din assets/cookbook. Nu se editează de mână. */\n'
(root / 'src/domain/recipeArtIndex.ts').write_text(note + 'export const RECIPE_ART: { key: string; title: string; category: string | null; also?: string[]; group?: string }[] = [\n' + ''.join(f"  {json.dumps(x, ensure_ascii=False)},\n" for x in index) + '];\n', 'utf8')
(root / 'src/ui/recipeArtFiles.ts').write_text(note + "import type { ImageSourcePropType } from 'react-native';\n\n/** `top`/`bottom`: unde începe și se termină preparatul în imagine (fracții din înălțime), ca spațiul gol să nu se rezerve. */\nexport const RECIPE_ART_FILES: Record<string, { full: ImageSourcePropType; thumb: ImageSourcePropType; top: number; bottom: number }> = {\n" + '\n'.join(files) + '\n};\n', 'utf8')
print(f'{len(index)} ilustrații')

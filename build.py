from pathlib import Path
s=Path('小番茄图片混淆.html').read_text('utf8')
Path('index.html').write_text(s,'utf8')
def read(name):
    return Path('assets',name).read_text('utf-8-sig').replace('</script','<\\/script')
for name in ['exif.js','piexif.js','editor.js','batch.js']:
    s=s.replace(f'<script src="assets/{name}"></script>', '<script>\n'+read(name)+'\n</script>')
s=s.replace('<option value="mesh">MediaPipe · 轮廓</option>','').replace('或换用人脸轮廓模式','')
s=s.replace('</head>','<script type="text/plain">'+'\n'.join(read(n) for n in ['NOTICE.txt','ORT-LICENSE.txt','LICENSE.md','LICENSE.txt','Apache-2.0.txt'])+'</script></head>')
s=s.replace('</body>','<script type="text/plain" id="embeddedYolo">'+read('yolo-data.js')+'</script>\n</body>')
s=s.replace('<select id="engine"', '<select style="display:none!important" id="engine"')
out=Path('单文件版')
out.mkdir(exist_ok=True)
target=out/'烧猫的小番茄图片混淆.html'
target.write_text(s,'utf8')


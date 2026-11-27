from pathlib import Path
import shutil

src = Path(r'C:\Users\oneha\axiom-terminal')
dst = Path(r'C:\Users\oneha\axiom-gh')
skip_dirs = {'node_modules', 'dist', 'out', '.git', '.vscode'}
skip_files = {p.name for p in src.glob('capture*.png')} | {'.DS_Store'}
skip_suffixes = {'.log'}

for item in src.iterdir():
    if item.name in skip_dirs or item.name in skip_files or item.suffix in skip_suffixes:
        continue
    target = dst / item.name
    if item.is_dir():
        shutil.copytree(item, target, dirs_exist_ok=True, ignore=shutil.ignore_patterns(*skip_dirs, '*.log'))
    else:
        shutil.copy2(item, target)

print('copied', len([p for p in dst.rglob('*') if p.is_file()]), 'files')
for p in sorted(dst.rglob('*')):
    if p.is_file() and p.relative_to(dst).parts[0] in {'src', 'scripts', '.github', 'build'}:
        print(' ', p.relative_to(dst))


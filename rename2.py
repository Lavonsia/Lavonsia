import os

root_dir = r"c:\Users\moham\Downloads\Projectss\Cura AI"
ignore_dirs = {'.git', 'node_modules', '.gemini', 'dist', 'build'}
ignore_exts = {'.png', '.svg', '.jpg', '.jpeg', '.zip', '.docx', '.pdf'}

replacements = {
    'lavonsiaApi': 'lavonsiaApi',
    'lavonsiaSaveUser': 'lavonsiaSaveUser',
    'lavonsiaShowToast': 'lavonsiaShowToast',
    'lavonsiaState': 'lavonsiaState'
}

def process_files():
    for dirpath, dirnames, filenames in os.walk(root_dir, topdown=True):
        dirnames[:] = [d for d in dirnames if d not in ignore_dirs]
        for filename in filenames:
            ext = os.path.splitext(filename)[1].lower()
            if ext in ignore_exts: continue
            
            filepath = os.path.join(dirpath, filename)
            try:
                with open(filepath, 'r', encoding='utf-8') as f:
                    content = f.read()
            except Exception:
                continue
                
            new_content = content
            for old_str, new_str in replacements.items():
                new_content = new_content.replace(old_str, new_str)
                
            if content != new_content:
                with open(filepath, 'w', encoding='utf-8') as f:
                    f.write(new_content)
                print(f"Updated camelCase in: {filepath}")

if __name__ == "__main__":
    process_files()

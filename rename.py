import os
import re

root_dir = r"c:\Users\moham\Downloads\Projectss\Lavonsia"

# Directories and extensions to ignore
ignore_dirs = {'.git', 'node_modules', '.gemini', 'dist', 'build'}
ignore_exts = {'.png', '.svg', '.jpg', '.jpeg', '.zip', '.docx', '.pdf'}

def rename_content(content):
    # LAVONSIA -> LAVONSIA
    content = re.sub(r'LAVONSIA\.\s*AI', 'LAVONSIA', content, flags=re.IGNORECASE)
    # Lavonsia -> Lavonsia
    content = re.sub(r'Lavonsia\s*AI', 'Lavonsia', content, flags=re.IGNORECASE)
    # LAVONSIA -> lavonsia
    content = re.sub(r'lavonsia\.ai', 'lavonsia', content, flags=re.IGNORECASE)
    # lavonsia -> lavonsia
    content = re.sub(r'lavonsia', 'lavonsia', content, flags=re.IGNORECASE)
    # Lavonsia -> lavonsia
    content = re.sub(r'Lavonsia', 'lavonsia', content, flags=re.IGNORECASE)
    # Lavonsia -> Lavonsia
    content = re.sub(r'\bCura\b', 'Lavonsia', content)
    content = re.sub(r'\bcura\b', 'lavonsia', content)
    content = re.sub(r'\bCURA\b', 'LAVONSIA', content)
    return content

def rename_path(name):
    return rename_content(name)

def process_files():
    # First, rename contents of all files
    for dirpath, dirnames, filenames in os.walk(root_dir, topdown=True):
        # Exclude ignored directories by modifying dirnames in place (requires topdown=True)
        dirnames[:] = [d for d in dirnames if d not in ignore_dirs]
        
        for filename in filenames:
            ext = os.path.splitext(filename)[1].lower()
            if ext in ignore_exts:
                continue
            
            filepath = os.path.join(dirpath, filename)
            try:
                with open(filepath, 'r', encoding='utf-8') as f:
                    content = f.read()
            except Exception as e:
                # Silently skip files we can't read as utf-8
                continue
                
            new_content = rename_content(content)
            
            if content != new_content:
                try:
                    with open(filepath, 'w', encoding='utf-8') as f:
                        f.write(new_content)
                    print(f"Updated content in: {filepath}")
                except Exception as e:
                    pass

    # Now, rename files and directories bottom-up
    for dirpath, dirnames, filenames in os.walk(root_dir, topdown=False):
        # Even with bottom-up, we don't traverse inside ignored dirs if we filter them, 
        # wait, topdown=False doesn't let us filter dirnames for traversal!
        # So we just skip if any part of the path is in ignore_dirs
        path_parts = set(dirpath.split(os.sep))
        if path_parts.intersection(ignore_dirs):
            continue
            
        # Rename files
        for filename in filenames:
            new_name = rename_path(filename)
            if new_name != filename:
                old_path = os.path.join(dirpath, filename)
                new_path = os.path.join(dirpath, new_name)
                os.rename(old_path, new_path)
                print(f"Renamed file: {old_path} -> {new_path}")
                
        # Rename directories
        for dirname in dirnames:
            if dirname in ignore_dirs:
                continue
            new_name = rename_path(dirname)
            if new_name != dirname:
                old_path = os.path.join(dirpath, dirname)
                new_path = os.path.join(dirpath, new_name)
                os.rename(old_path, new_path)
                print(f"Renamed dir: {old_path} -> {new_path}")

if __name__ == "__main__":
    process_files()

// Export/Import utilities for Zenith note-taking app

// --- Export Functions ---

export const exportToJSON = (notes, folders) => {
    const data = {
        version: '1.0',
        exportDate: new Date().toISOString(),
        notes,
        folders
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zenith-notes-${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
};

export const exportNoteToMarkdown = (note) => {
    const content = `# ${note.title}\n\n${note.content}`;
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const sanitizedTitle = note.title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    link.download = `${sanitizedTitle}.md`;
    link.click();
    URL.revokeObjectURL(url);
};

export const exportAllNotesToMarkdownZip = async (notes, folders) => {
    // Dynamically import JSZip
    const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;

    const zip = new JSZip();

    // Create folder structure
    const folderMap = {};
    folders.forEach(folder => {
        folderMap[folder.id] = folder.name;
    });

    // Add notes to zip
    notes.forEach(note => {
        const content = `# ${note.title}\n\n${note.content}`;
        const sanitizedTitle = note.title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
        const fileName = `${sanitizedTitle}.md`;

        if (note.folder && folderMap[note.folder]) {
            const folderName = folderMap[note.folder].replace(/[^a-z0-9]/gi, '_').toLowerCase();
            zip.folder(folderName).file(fileName, content);
        } else {
            zip.file(fileName, content);
        }
    });

    // Generate and download zip
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zenith-notes-${new Date().toISOString().split('T')[0]}.zip`;
    link.click();
    URL.revokeObjectURL(url);
};

// --- Import Functions ---

export const importFromJSON = async (file, onImport) => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = async (e) => {
            try {
                const data = JSON.parse(e.target.result);

                // Validate structure
                if (!data.notes || !Array.isArray(data.notes)) {
                    throw new Error('Invalid JSON structure: missing notes array');
                }

                // Import folders first
                if (data.folders && Array.isArray(data.folders)) {
                    for (const folder of data.folders) {
                        await onImport('folder', folder);
                    }
                }

                // Import notes
                for (const note of data.notes) {
                    await onImport('note', note);
                }

                resolve({
                    success: true,
                    notesCount: data.notes.length,
                    foldersCount: data.folders?.length || 0
                });
            } catch (error) {
                reject(error);
            }
        };

        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsText(file);
    });
};

export const importMarkdownFile = async (file, onImport) => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = async (e) => {
            try {
                const content = e.target.result;
                const fileName = file.name.replace('.md', '');

                // Try to extract title from first H1
                const h1Match = content.match(/^#\s+(.+)$/m);
                const title = h1Match ? h1Match[1] : fileName;

                // Remove the title from content if found
                const noteContent = h1Match
                    ? content.replace(/^#\s+.+$/m, '').trim()
                    : content;

                const note = {
                    id: Math.random().toString(36).substr(2, 9),
                    title,
                    content: noteContent,
                    folder: null
                };

                await onImport('note', note);

                resolve({
                    success: true,
                    notesCount: 1
                });
            } catch (error) {
                reject(error);
            }
        };

        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsText(file);
    });
};

export const importMarkdownZip = async (file, onImport) => {
    try {
        // Dynamically import JSZip
        const JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm')).default;

        const zip = await JSZip.loadAsync(file);
        const folderMap = {};
        let notesCount = 0;

        // First pass: create folders
        for (const [path, zipEntry] of Object.entries(zip.files)) {
            if (zipEntry.dir) {
                const folderName = path.replace(/\/$/, '');
                const folder = {
                    id: Math.random().toString(36).substr(2, 9),
                    name: folderName
                };
                await onImport('folder', folder);
                folderMap[folderName] = folder.id;
            }
        }

        // Second pass: create notes
        for (const [path, zipEntry] of Object.entries(zip.files)) {
            if (!zipEntry.dir && path.endsWith('.md')) {
                const content = await zipEntry.async('text');
                const pathParts = path.split('/');
                const fileName = pathParts.pop().replace('.md', '');
                const folderName = pathParts.length > 0 ? pathParts.join('/') : null;

                // Try to extract title from first H1
                const h1Match = content.match(/^#\s+(.+)$/m);
                const title = h1Match ? h1Match[1] : fileName;

                // Remove the title from content if found
                const noteContent = h1Match
                    ? content.replace(/^#\s+.+$/m, '').trim()
                    : content;

                const note = {
                    id: Math.random().toString(36).substr(2, 9),
                    title,
                    content: noteContent,
                    folder: folderName ? folderMap[folderName] : null
                };

                await onImport('note', note);
                notesCount++;
            }
        }

        return {
            success: true,
            notesCount,
            foldersCount: Object.keys(folderMap).length
        };
    } catch (error) {
        throw new Error(`Failed to import zip: ${error.message}`);
    }
};

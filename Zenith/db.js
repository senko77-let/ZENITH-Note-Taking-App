// IndexedDB wrapper for Zenith note-taking app
const DB_NAME = 'ZenithDB';
const DB_VERSION = 1;

class ZenithDB {
    constructor() {
        this.db = null;
    }

    // Initialize database
    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.db = request.result;
                resolve(this.db);
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;

                // Notes store
                if (!db.objectStoreNames.contains('notes')) {
                    const notesStore = db.createObjectStore('notes', { keyPath: 'id' });
                    notesStore.createIndex('folder', 'folder', { unique: false });
                    notesStore.createIndex('updatedAt', 'updatedAt', { unique: false });
                }

                // Folders store with parent support and color
                if (!db.objectStoreNames.contains('folders')) {
                    const foldersStore = db.createObjectStore('folders', { keyPath: 'id' });
                    foldersStore.createIndex('parent', 'parent', { unique: false });
                }

                // Trash store
                if (!db.objectStoreNames.contains('trash')) {
                    const trashStore = db.createObjectStore('trash', { keyPath: 'id' });
                    trashStore.createIndex('deletedAt', 'deletedAt', { unique: false });
                }

                // Versions store (for version history)
                if (!db.objectStoreNames.contains('versions')) {
                    const versionsStore = db.createObjectStore('versions', { keyPath: 'id', autoIncrement: true });
                    versionsStore.createIndex('noteId', 'noteId', { unique: false });
                    versionsStore.createIndex('timestamp', 'timestamp', { unique: false });
                }

                // Preferences store (for UI state like folder collapse)
                if (!db.objectStoreNames.contains('preferences')) {
                    db.createObjectStore('preferences', { keyPath: 'key' });
                }
            };
        });
    }

    // --- Notes Operations ---

    async getAllNotes() {
        const tx = this.db.transaction('notes', 'readonly');
        const store = tx.objectStore('notes');
        return new Promise((resolve, reject) => {
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async getNote(id) {
        const tx = this.db.transaction('notes', 'readonly');
        const store = tx.objectStore('notes');
        return new Promise((resolve, reject) => {
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async saveNote(note) {
        const now = new Date().toISOString();
        const noteData = {
            ...note,
            updatedAt: now,
            createdAt: note.createdAt || now
        };

        const tx = this.db.transaction('notes', 'readwrite');
        const store = tx.objectStore('notes');
        return new Promise((resolve, reject) => {
            const request = store.put(noteData);
            request.onsuccess = () => resolve(noteData);
            request.onerror = () => reject(request.error);
        });
    }

    async deleteNote(id) {
        // Move to trash instead of permanent delete
        const note = await this.getNote(id);
        if (!note) return;

        await this.moveToTrash({
            originalId: id,
            originalType: 'note',
            data: note
        });

        const tx = this.db.transaction('notes', 'readwrite');
        const store = tx.objectStore('notes');
        return new Promise((resolve, reject) => {
            const request = store.delete(id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    // --- Folders Operations ---

    async getAllFolders() {
        const tx = this.db.transaction('folders', 'readonly');
        const store = tx.objectStore('folders');
        return new Promise((resolve, reject) => {
            const request = store.getAll();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async saveFolder(folder) {
        const folderData = {
            ...folder,
            parent: folder.parent || null,
            color: folder.color || '#a855f7',
            createdAt: folder.createdAt || new Date().toISOString()
        };

        const tx = this.db.transaction('folders', 'readwrite');
        const store = tx.objectStore('folders');
        return new Promise((resolve, reject) => {
            const request = store.put(folderData);
            request.onsuccess = () => resolve(folderData);
            request.onerror = () => reject(request.error);
        });
    }

    async deleteFolder(id) {
        const folder = await this.getFolder(id);
        if (folder) {
            await this.moveToTrash({
                originalId: id,
                originalType: 'folder',
                data: folder
            });
        }

        const tx = this.db.transaction('folders', 'readwrite');
        const store = tx.objectStore('folders');
        return new Promise((resolve, reject) => {
            const request = store.delete(id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async getFolder(id) {
        const tx = this.db.transaction('folders', 'readonly');
        const store = tx.objectStore('folders');
        return new Promise((resolve, reject) => {
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    // --- Version History Operations ---

    async saveVersion(noteId, title, content, autoSave = true) {
        const version = {
            noteId,
            title,
            content,
            timestamp: new Date().toISOString(),
            autoSave
        };

        const tx = this.db.transaction('versions', 'readwrite');
        const store = tx.objectStore('versions');
        return new Promise((resolve, reject) => {
            const request = store.add(version);
            request.onsuccess = () => resolve({ ...version, id: request.result });
            request.onerror = () => reject(request.error);
        });
    }

    async getVersionHistory(noteId, limit = 50) {
        const tx = this.db.transaction('versions', 'readonly');
        const store = tx.objectStore('versions');
        const index = store.index('noteId');

        return new Promise((resolve, reject) => {
            const request = index.getAll(noteId);
            request.onsuccess = () => {
                const versions = request.result
                    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
                    .slice(0, limit);
                resolve(versions);
            };
            request.onerror = () => reject(request.error);
        });
    }

    async deleteOldVersions(noteId, keepCount = 20) {
        const versions = await this.getVersionHistory(noteId, 9999);
        if (versions.length <= keepCount) return;

        const toDelete = versions.slice(keepCount);
        const tx = this.db.transaction('versions', 'readwrite');
        const store = tx.objectStore('versions');

        for (const version of toDelete) {
            store.delete(version.id);
        }

        return new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }

    // --- Trash Operations ---

    async moveToTrash(item) {
        const trashItem = {
            id: item.originalId,
            originalType: item.originalType,
            data: item.data,
            deletedAt: new Date().toISOString()
        };

        const tx = this.db.transaction('trash', 'readwrite');
        const store = tx.objectStore('trash');
        return new Promise((resolve, reject) => {
            const request = store.put(trashItem);
            request.onsuccess = () => resolve(trashItem);
            request.onerror = () => reject(request.error);
        });
    }

    async getAllTrash() {
        const tx = this.db.transaction('trash', 'readonly');
        const store = tx.objectStore('trash');
        return new Promise((resolve, reject) => {
            const request = store.getAll();
            request.onsuccess = () => {
                const items = request.result.sort((a, b) =>
                    new Date(b.deletedAt) - new Date(a.deletedAt)
                );
                resolve(items);
            };
            request.onerror = () => reject(request.error);
        });
    }

    async restoreFromTrash(id) {
        const tx = this.db.transaction('trash', 'readonly');
        const store = tx.objectStore('trash');

        return new Promise((resolve, reject) => {
            const request = store.get(id);
            request.onsuccess = async () => {
                const trashItem = request.result;
                if (!trashItem) {
                    reject(new Error('Item not found in trash'));
                    return;
                }

                // Restore to appropriate store
                if (trashItem.originalType === 'note') {
                    await this.saveNote(trashItem.data);
                } else if (trashItem.originalType === 'folder') {
                    await this.saveFolder(trashItem.data);
                }

                // Remove from trash
                await this.permanentlyDeleteFromTrash(id);
                resolve(trashItem.data);
            };
            request.onerror = () => reject(request.error);
        });
    }

    async permanentlyDeleteFromTrash(id) {
        const tx = this.db.transaction('trash', 'readwrite');
        const store = tx.objectStore('trash');
        return new Promise((resolve, reject) => {
            const request = store.delete(id);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    async emptyTrash() {
        const tx = this.db.transaction('trash', 'readwrite');
        const store = tx.objectStore('trash');
        return new Promise((resolve, reject) => {
            const request = store.clear();
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }

    // --- Preferences Operations ---

    async getPreference(key) {
        const tx = this.db.transaction('preferences', 'readonly');
        const store = tx.objectStore('preferences');
        return new Promise((resolve, reject) => {
            const request = store.get(key);
            request.onsuccess = () => resolve(request.result?.value);
            request.onerror = () => reject(request.error);
        });
    }

    async setPreference(key, value) {
        const tx = this.db.transaction('preferences', 'readwrite');
        const store = tx.objectStore('preferences');
        return new Promise((resolve, reject) => {
            const request = store.put({ key, value });
            request.onsuccess = () => resolve(value);
            request.onerror = () => reject(request.error);
        });
    }

    // --- Migration from localStorage ---

    async migrateFromLocalStorage() {
        const notesData = localStorage.getItem('zenith_notes');
        const foldersData = localStorage.getItem('zenith_folders');

        if (!notesData && !foldersData) {
            return { migrated: false, message: 'No data to migrate' };
        }

        let migratedCount = 0;

        // Migrate notes
        if (notesData) {
            try {
                const notes = JSON.parse(notesData);
                for (const note of notes) {
                    await this.saveNote(note);
                    migratedCount++;
                }
            } catch (error) {
                console.error('Error migrating notes:', error);
            }
        }

        // Migrate folders
        if (foldersData) {
            try {
                const folders = JSON.parse(foldersData);
                for (const folder of folders) {
                    await this.saveFolder(folder);
                }
            } catch (error) {
                console.error('Error migrating folders:', error);
            }
        }

        // Keep localStorage as backup
        localStorage.setItem('zenith_migrated_backup', new Date().toISOString());

        return {
            migrated: true,
            message: `Migrated ${migratedCount} notes`,
            notesCount: migratedCount
        };
    }
}

// Singleton instance
const db = new ZenithDB();

export default db;

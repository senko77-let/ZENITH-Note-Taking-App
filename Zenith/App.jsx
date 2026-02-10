import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import {
  FileText, Folder, Search, Plus, Trash2,
  X, ChevronRight, ChevronDown, Network, Edit3, Eye, Columns,
  Download, Upload, Clock, RotateCcw, AlertCircle, FolderPlus
} from 'lucide-react';
import db from './db.js';
import {
  exportToJSON,
  exportNoteToMarkdown,
  exportAllNotesToMarkdownZip,
  importFromJSON,
  importMarkdownFile,
  importMarkdownZip
} from './exportImport.js';

// --- Constants ---
const FOLDER_COLORS = [
  '#a855f7', //purple
  '#3b82f6', // blue
  '#10b981', // green
  '#f59e0b', // amber
  '#ef4444', // red
  '#ec4899', // pink
  '#8b5cf6', // violet
  '#06b6d4', // cyan
];

// --- Helpers ---
const generateId = () => Math.random().toString(36).substr(2, 9);

const parseMarkdown = (text) => {
  if (!text) return '';
  let html = text
    .replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code class="language-$1">$2</code></pre>')
    .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
    .replace(/\[\[(.*?)\]\]/g, '<span class="wiki-link" data-link="$1">$1</span>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/^### (.*$)/gm, '<h3>$1</h3>')
    .replace(/^## (.*$)/gm, '<h2>$1</h2>')
    .replace(/^# (.*$)/gm, '<h1>$1</h1>')
    .replace(/^- \[x\] (.*$)/gm, '<div class="checkbox checked"><input type="checkbox" checked disabled> $1</div>')
    .replace(/^- \[ \] (.*$)/gm, '<div class="checkbox"><input type="checkbox" disabled> $1</div>')
    .replace(/^- (.*$)/gm, '<li>$1</li>')
    .replace(/^> (.*$)/gm, '<blockquote>$1</blockquote>');
  
  html = html.replace(/(<li>.*<\/li>)/gs, '<ul>$1</ul>');
  
  const lines = html.split('\n');
  const result = [];
  for (let line of lines) {
    if (!line.trim()) continue;
    if (line.startsWith('<h') || line.startsWith('<ul') || line.startsWith('<pre') || 
        line.startsWith('<blockquote') || line.startsWith('<div class="checkbox')) {
      result.push(line);
    } else {
      result.push(`<p>${line}</p>`);
    }
  }
  
  return result.join('');
};

// --- Graph Canvas Component ---
const GraphCanvas = ({ notes, activeNoteId, onNodeClick }) => {
  const canvasRef = useRef(null);
  
  useEffect(() => {
    if (!canvasRef.current) return;
    
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
    
    if (notes.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    
    const nodes = notes.map(n => ({ 
      id: n.id, 
      label: n.title || 'Untitled', 
      x: Math.random() * (canvas.width - 100) + 50, 
      y: Math.random() * (canvas.height - 100) + 50, 
      vx: 0, 
      vy: 0 
    }));

    const edges = [];
    notes.forEach(source => {
      const links = (source.content.match(/\[\[(.*?)\]\]/g) || []).map(l => l.slice(2, -2));
      links.forEach(title => {
        const target = notes.find(n => n.title.toLowerCase() === title.toLowerCase());
        if (target) edges.push({ source: source.id, target: target.id });
      });
    });

    let frame;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      
      // Apply forces
      nodes.forEach(n => {
        nodes.forEach(o => {
          if (n === o) return;
          const dx = n.x - o.x, dy = n.y - o.y;
          const d = Math.sqrt(dx*dx + dy*dy) || 1;
          const f = 150 / (d * d);
          n.vx += (dx/d)*f; n.vy += (dy/d)*f;
        });
        
        edges.forEach(e => {
          if (e.source === n.id || e.target === n.id) {
            const other = nodes.find(o => o.id === (e.source === n.id ? e.target : e.source));
            if (other) {
              const dx = other.x - n.x, dy = other.y - n.y;
              const d = Math.sqrt(dx*dx + dy*dy) || 1;
              const f = (d - 100) * 0.05;
              n.vx += (dx/d)*f; n.vy += (dy/d)*f;
            }
          }
        });
        
        n.vx += (canvas.width/2 - n.x) * 0.01;
        n.vy += (canvas.height/2 - n.y) * 0.01;
        n.vx *= 0.85; n.vy *= 0.85;
        n.x += n.vx; n.y += n.vy;
        
        n.x = Math.max(30, Math.min(canvas.width - 30, n.x));
        n.y = Math.max(30, Math.min(canvas.height - 30, n.y));
      });

      // Draw edges
      edges.forEach(e => {
        const s = nodes.find(n => n.id === e.source);
        const t = nodes.find(n => n.id === e.target);
        if (s && t) {
          ctx.strokeStyle = '#525252';
          ctx.lineWidth = 1;
          ctx.beginPath(); 
          ctx.moveTo(s.x, s.y); 
          ctx.lineTo(t.x, t.y); 
          ctx.stroke();
        }
      });

      // Draw nodes
      nodes.forEach(n => {
        const active = n.id === activeNoteId;
        ctx.fillStyle = active ? '#a855f7' : '#525252';
        ctx.beginPath(); 
        ctx.arc(n.x, n.y, active ? 7 : 5, 0, Math.PI*2); 
        ctx.fill();
        
        ctx.fillStyle = active ? '#fff' : '#a3a3a3';
        ctx.font = active ? 'bold 12px sans-serif' : '11px sans-serif';
        const textWidth = ctx.measureText(n.label).width;
        ctx.fillText(n.label, n.x - textWidth/2, n.y - 12);
      });
      
      frame = requestAnimationFrame(tick);
    };
    tick();
    
    const handleClick = (e) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      
      for (let node of nodes) {
        const dist = Math.sqrt((x - node.x)**2 + (y - node.y)**2);
        if (dist < 20) {
          onNodeClick(node.id);
          break;
        }
      }
    };
    
    canvas.addEventListener('click', handleClick);
    
    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('click', handleClick);
    };
  }, [notes, activeNoteId, onNodeClick]);

  return <canvas ref={canvasRef} className="w-full h-full cursor-pointer" />;
};

// --- Folder Tree Component ---
const FolderTree = ({
  folders,
  notes,
  expandedFolders,
  activeNoteId,
  onToggleFolder,
  onSelectNote,
  onDeleteNote,
  onNoteDropped,
  onFolderColorChange
}) => {
  const [draggedNoteId, setDraggedNoteId] = useState(null);

  // Build folder hierarchy
  const buildTree = () => {
    const folderMap = {};
    const rootFolders = [];

    // Create map of all folders
    folders.forEach(folder => {
      folderMap[folder.id] = { ...folder, children: [] };
    });

    // Build parent-child relationships
    folders.forEach(folder => {
      if (folder.parent && folderMap[folder.parent]) {
        folderMap[folder.parent].children.push(folderMap[folder.id]);
      } else {
        rootFolders.push(folderMap[folder.id]);
      }
    });

    return rootFolders;
  };

  const handleDragStart = (e, noteId) => {
    setDraggedNoteId(noteId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', noteId);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e, folderId) => {
    e.preventDefault();
    e.stopPropagation();

    if (draggedNoteId) {
      onNoteDropped(draggedNoteId, folderId);
      setDraggedNoteId(null);
    }
  };

  const renderNote = (note) => (
    <div
      key={note.id}
      draggable
      onDragStart={(e) => handleDragStart(e, note.id)}
      onClick={() => onSelectNote(note.id)}
      className={`group flex items-center justify-between p-2 ml-6 mb-1 rounded-lg cursor-pointer transition-colors ${
        activeNoteId === note.id
          ? 'bg-purple-500/20 border border-purple-500/30'
          : 'hover:bg-neutral-800'
      }`}
    >
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <FileText size={14} className="flex-shrink-0 text-neutral-500" />
        <span className="truncate text-sm">{note.title}</span>
      </div>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onDeleteNote(note.id);
        }}
        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-500/20 rounded transition-opacity"
      >
        <Trash2 size={12} className="text-red-400" />
      </button>
    </div>
  );

  const renderFolder = (folder, level = 0) => {
    const isExpanded = expandedFolders[folder.id];
    const folderNotes = notes.filter(n => n.folder === folder.id);
    const hasContent = folderNotes.length > 0 || (folder.children && folder.children.length > 0);

    return (
      <div key={folder.id} style={{ marginLeft: `${level * 12}px` }}>
        <div
          className="group flex items-center justify-between p-2 mb-1 rounded-lg hover:bg-neutral-800 cursor-pointer transition-colors"
          onDragOver={handleDragOver}
          onDrop={(e) => handleDrop(e, folder.id)}
        >
          <div className="flex items-center gap-2 flex-1" onClick={() => onToggleFolder(folder.id)}>
            {hasContent && (
              <span className="text-neutral-500">
                {isExpanded ? (
                  <ChevronDown size={16} />
                ) : (
                  <ChevronRight size={16} />
                )}
              </span>
            )}
            {!hasContent && <span className="w-4" />}
            <Folder size={16} style={{ color: folder.color || '#a855f7' }} />
            <span className="text-sm font-medium">{folder.name}</span>
          </div>

          {/* Color picker */}
          <div className="opacity-0 group-hover:opacity-100 flex gap-1">
            {FOLDER_COLORS.map(color => (
              <button
                key={color}
                onClick={(e) => {
                  e.stopPropagation();
                  onFolderColorChange(folder.id, color);
                }}
                className="w-4 h-4 rounded-full border border-neutral-600 hover:scale-110 transition-transform"
                style={{ backgroundColor: color }}
                title="Change folder color"
              />
            ))}
          </div>
        </div>

        {isExpanded && (
          <div>
            {/* Child folders */}
            {folder.children && folder.children.map(child => renderFolder(child, level + 1))}

            {/* Notes in this folder */}
            {folderNotes.map(note => renderNote(note))}
          </div>
        )}
      </div>
    );
  };

  const tree = buildTree();
  const rootNotes = notes.filter(n => !n.folder);

  return (
    <div>
      {/* Root level folders */}
      {tree.map(folder => renderFolder(folder))}

      {/* Root level notes (no folder) */}
      {rootNotes.map(note => renderNote(note))}
    </div>
  );
};

// --- Main App ---
export default function ZenithApp() {
  const [notes, setNotes] = useState([]);
  const [folders, setFolders] = useState([]);
  const [activeNoteId, setActiveNoteId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [viewMode, setViewMode] = useState('split');
  const [expandedFolders, setExpandedFolders] = useState({});
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  
  const editorRef = useRef(null);
  const fileInputRef = useRef(null);

  // Initialize database
  useEffect(() => {
    const initDB = async () => {
      try {
        await db.init();
        
        // Try migration from localStorage first
        const migrationResult = await db.migrateFromLocalStorage();
        if (migrationResult.migrated) {
          console.log('Migrated data from localStorage:', migrationResult.message);
        }
        
        // Load notes and folders
        const loadedNotes = await db.getAllNotes();
        const loadedFolders = await db.getAllFolders();
        
        setNotes(loadedNotes);
        setFolders(loadedFolders);
        
        // If no notes exist, create welcome note
        if (loadedNotes.length === 0) {
          const welcomeNote = {
            id: generateId(),
            title: 'Welcome to Zenith',
            content: '# Welcome to Zenith\n\nStart writing your notes here. Use **markdown** for formatting!\n\n## Features\n- Create and organize notes\n- Link notes with [[Note Name]]\n- View connections in graph mode\n- Split editor/preview\n\nTry creating a new note with the + button!',
            folder: null
          };
          await db.saveNote(welcomeNote);
          setNotes([welcomeNote]);
          setActiveNoteId(welcomeNote.id);
        } else if (loadedNotes.length > 0 && !activeNoteId) {
          setActiveNoteId(loadedNotes[0].id);
        }
        
        setIsInitialized(true);
      } catch (error) {
        console.error('Failed to initialize database:', error);
        alert('Failed to initialize database. Check console for details.');
      }
    };
    
    initDB();
  }, []);

  const activeNote = notes.find(n => n.id === activeNoteId);

  const handleUpdate = async (field, value) => {
    const updatedNotes = notes.map(n => 
      n.id === activeNoteId ? { ...n, [field]: value } : n
    );
    setNotes(updatedNotes);
    
    // Save to database
    const noteToSave = updatedNotes.find(n => n.id === activeNoteId);
    if (noteToSave) {
      await db.saveNote(noteToSave);
    }
  };
  
  const createNote = async () => {
    const newNote = {
      id: generateId(),
      title: 'Untitled',
      content: '',
      folder: null
    };
    
    await db.saveNote(newNote);
    setNotes([...notes, newNote]);
    setActiveNoteId(newNote.id);
  };
  
  const deleteNote = async (id) => {
    if (!confirm('Move this note to trash?')) return;
    
    await db.deleteNote(id);
    const updatedNotes = notes.filter(n => n.id !== id);
    setNotes(updatedNotes);
    
    if (activeNoteId === id) {
      setActiveNoteId(updatedNotes[0]?.id || null);
    }
  };
  
  const createFolder = async () => {
    const name = prompt('Folder name:');
    if (!name) return;
    
    const newFolder = {
      id: generateId(),
      name,
      parent: null,
      color: FOLDER_COLORS[0]
    };
    
    await db.saveFolder(newFolder);
    setFolders([...folders, newFolder]);
  };
  
  const toggleFolder = (id) => {
    setExpandedFolders({...expandedFolders, [id]: !expandedFolders[id]});
  };

  const handleNoteDropped = async (noteId, folderId) => {
    const updatedNotes = notes.map(n => 
      n.id === noteId ? { ...n, folder: folderId } : n
    );
    setNotes(updatedNotes);
    
    const noteToSave = updatedNotes.find(n => n.id === noteId);
    if (noteToSave) {
      await db.saveNote(noteToSave);
    }
  };

  const handleFolderColorChange = async (folderId, color) => {
    const updatedFolders = folders.map(f => 
      f.id === folderId ? { ...f, color } : f
    );
    setFolders(updatedFolders);
    
    const folderToSave = updatedFolders.find(f => f.id === folderId);
    if (folderToSave) {
      await db.saveFolder(folderToSave);
    }
  };
  
  const handleWikiLinkClick = (e) => {
    if (e.target.classList.contains('wiki-link')) {
      const linkTitle = e.target.getAttribute('data-link');
      const linkedNote = notes.find(n => n.title.toLowerCase() === linkTitle.toLowerCase());
      if (linkedNote) {
        setActiveNoteId(linkedNote.id);
      }
    }
  };

  // Export handlers
  const handleExportJSON = () => {
    exportToJSON(notes, folders);
    setShowExportMenu(false);
  };

  const handleExportMarkdown = () => {
    if (activeNote) {
      exportNoteToMarkdown(activeNote);
      setShowExportMenu(false);
    }
  };

  const handleExportMarkdownZip = async () => {
    await exportAllNotesToMarkdownZip(notes, folders);
    setShowExportMenu(false);
  };

  // Import handler
  const handleImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const onImport = async (type, data) => {
        if (type === 'note') {
          await db.saveNote(data);
          setNotes(await db.getAllNotes());
        } else if (type === 'folder') {
          await db.saveFolder(data);
          setFolders(await db.getAllFolders());
        }
      };

      if (file.name.endsWith('.json')) {
        const result = await importFromJSON(file, onImport);
        alert(`Imported ${result.notesCount} notes and ${result.foldersCount} folders`);
      } else if (file.name.endsWith('.md')) {
        await importMarkdownFile(file, onImport);
        alert('Markdown file imported successfully');
      } else if (file.name.endsWith('.zip')) {
        const result = await importMarkdownZip(file, onImport);
        alert(`Imported ${result.notesCount} notes from zip`);
      }

      setShowExportMenu(false);
    } catch (error) {
      console.error('Import error:', error);
      alert(`Import failed: ${error.message}`);
    }

    // Reset file input
    e.target.value = '';
  };
  
  const filteredNotes = notes.filter(n => 
    n.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    n.content.toLowerCase().includes(searchQuery.toLowerCase())
  );

  if (!isInitialized) {
    return (
      <div className="flex h-screen w-full bg-neutral-950 text-neutral-200 items-center justify-center">
        <div className="text-center">
          <div className="text-xl font-bold bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent mb-4">
            Zenith
          </div>
          <p className="text-neutral-500">Initializing...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full bg-neutral-950 text-neutral-200 font-sans overflow-hidden">
      {/* Sidebar */}
      {sidebarOpen && (
        <div className="w-72 bg-neutral-900 border-r border-neutral-800 flex flex-col">
          {/* Header */}
          <div className="p-4 border-b border-neutral-800">
            <div className="flex items-center justify-between mb-4">
              <h1 className="text-xl font-bold bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">
                Zenith
              </h1>
              <div className="flex gap-2">
                <button 
                  onClick={createNote}
                  className="p-2 hover:bg-neutral-800 rounded-lg transition-colors"
                  title="New Note"
                >
                  <Plus size={18} />
                </button>
                <button 
                  onClick={createFolder}
                  className="p-2 hover:bg-neutral-800 rounded-lg transition-colors"
                  title="New Folder"
                >
                  <FolderPlus size={18} />
                </button>
              </div>
            </div>
            
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" size={16} />
              <input
                type="text"
                placeholder="Search notes..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-neutral-800 border border-neutral-700 rounded-lg pl-10 pr-4 py-2 text-sm focus:outline-none focus:border-purple-500 transition-colors"
              />
            </div>
          </div>
          
          {/* Notes List */}
          <div className="flex-1 overflow-y-auto p-2">
            {searchQuery ? (
              // Simple list when searching
              filteredNotes.map(note => (
                <div
                  key={note.id}
                  onClick={() => setActiveNoteId(note.id)}
                  className={`group flex items-center justify-between p-3 mb-1 rounded-lg cursor-pointer transition-colors ${
                    activeNoteId === note.id
                      ? 'bg-purple-500/20 border border-purple-500/30'
                      : 'hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <FileText size={16} className="text-neutral-500 flex-shrink-0" />
                    <span className="truncate text-sm">{note.title}</span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteNote(note.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-red-500/20 rounded transition-opacity"
                  >
                    <Trash2 size={14} className="text-red-400" />
                  </button>
                </div>
              ))
            ) : (
              // Folder tree when not searching
              <FolderTree
                folders={folders}
                notes={notes}
                expandedFolders={expandedFolders}
                activeNoteId={activeNoteId}
                onToggleFolder={toggleFolder}
                onSelectNote={setActiveNoteId}
                onDeleteNote={deleteNote}
                onNoteDropped={handleNoteDropped}
                onFolderColorChange={handleFolderColorChange}
              />
            )}
          </div>
        </div>
      )}
      
      {/* Main Content */}
      <div className="flex-1 flex flex-col">
        {/* Toolbar */}
        <div className="h-14 bg-neutral-900 border-b border-neutral-800 flex items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 hover:bg-neutral-800 rounded-lg transition-colors"
            >
              <Network size={20} />
            </button>
            
            {activeNote && (
              <input
                type="text"
                value={activeNote.title}
                onChange={(e) => handleUpdate('title', e.target.value)}
                className="bg-transparent text-lg font-semibold focus:outline-none focus:text-purple-400 transition-colors"
                placeholder="Note title..."
              />
            )}
          </div>
          
          <div className="flex items-center gap-2">
            {/* Export/Import Menu */}
            <div className="relative">
              <button
                onClick={() => setShowExportMenu(!showExportMenu)}
                className="p-2 hover:bg-neutral-800 rounded-lg transition-colors"
                title="Export/Import"
              >
                <Download size={18} />
              </button>
              
              {showExportMenu && (
                <div className="absolute right-0 top-12 bg-neutral-800 border border-neutral-700 rounded-lg shadow-xl z-10 w-56">
                  <div className="p-2">
                    <p className="text-xs text-neutral-500 px-2 py-1 font-semibold">EXPORT</p>
                    <button
                      onClick={handleExportJSON}
                      className="w-full text-left px-3 py-2 hover:bg-neutral-700 rounded-lg transition-colors text-sm"
                    >
                      Export All as JSON
                    </button>
                    <button
                      onClick={handleExportMarkdown}
                      disabled={!activeNote}
                      className="w-full text-left px-3 py-2 hover:bg-neutral-700 rounded-lg transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Export Note as Markdown
                    </button>
                    <button
                      onClick={handleExportMarkdownZip}
                      className="w-full text-left px-3 py-2 hover:bg-neutral-700 rounded-lg transition-colors text-sm"
                    >
                      Export All as Markdown Zip
                    </button>
                    
                    <div className="border-t border-neutral-700 my-2"></div>
                    
                    <p className="text-xs text-neutral-500 px-2 py-1 font-semibold">IMPORT</p>
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full text-left px-3 py-2 hover:bg-neutral-700 rounded-lg transition-colors text-sm flex items-center gap-2"
                    >
                      <Upload size={16} />
                      Import File
                    </button>
                  </div>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.md,.zip"
                onChange={handleImport}
                className="hidden"
              />
            </div>
            
            {/* View Mode Buttons */}
            <button
              onClick={() => setViewMode('edit')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'edit' ? 'bg-purple-500/20 text-purple-400' : 'hover:bg-neutral-800'}`}
              title="Edit Mode"
            >
              <Edit3 size={18} />
            </button>
            <button
              onClick={() => setViewMode('split')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'split' ? 'bg-purple-500/20 text-purple-400' : 'hover:bg-neutral-800'}`}
              title="Split Mode"
            >
              <Columns size={18} />
            </button>
            <button
              onClick={() => setViewMode('preview')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'preview' ? 'bg-purple-500/20 text-purple-400' : 'hover:bg-neutral-800'}`}
              title="Preview Mode"
            >
              <Eye size={18} />
            </button>
            <button
              onClick={() => setViewMode('graph')}
              className={`p-2 rounded-lg transition-colors ${viewMode === 'graph' ? 'bg-purple-500/20 text-purple-400' : 'hover:bg-neutral-800'}`}
              title="Graph View"
            >
              <Network size={18} />
            </button>
          </div>
        </div>
        
        {/* Content Area */}
        {activeNote ? (
          viewMode === 'graph' ? (
            <div className="flex-1 bg-neutral-900">
              <GraphCanvas 
                notes={notes} 
                activeNoteId={activeNoteId} 
                onNodeClick={setActiveNoteId}
              />
            </div>
          ) : (
            <div className="flex-1 flex">
              {/* Editor */}
              {(viewMode === 'edit' || viewMode === 'split') && (
                <div className={`${viewMode === 'split' ? 'w-1/2' : 'w-full'} border-r border-neutral-800`}>
                  <textarea
                    ref={editorRef}
                    value={activeNote.content}
                    onChange={(e) => handleUpdate('content', e.target.value)}
                    className="w-full h-full bg-neutral-900 p-6 text-neutral-200 font-mono text-sm resize-none focus:outline-none leading-relaxed"
                    placeholder="Start writing..."
                    spellCheck="false"
                  />
                </div>
              )}
              
              {/* Preview */}
              {(viewMode === 'preview' || viewMode === 'split') && (
                <div 
                  className={`${viewMode === 'split' ? 'w-1/2' : 'w-full'} overflow-y-auto`}
                  onClick={handleWikiLinkClick}
                >
                  <div 
                    className="custom-markdown p-6 max-w-3xl mx-auto"
                    dangerouslySetInnerHTML={{ __html: parseMarkdown(activeNote.content) }}
                  />
                </div>
              )}
            </div>
          )
        ) : (
          <div className="flex-1 flex items-center justify-center text-neutral-500">
            <div className="text-center">
              <FileText size={48} className="mx-auto mb-4 opacity-50" />
              <p>No note selected</p>
              <button
                onClick={createNote}
                className="mt-4 px-4 py-2 bg-purple-500 hover:bg-purple-600 rounded-lg transition-colors"
              >
                Create a note
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Render root
const root = createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <ZenithApp />
  </React.StrictMode>
);
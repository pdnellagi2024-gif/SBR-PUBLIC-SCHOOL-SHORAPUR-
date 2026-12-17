import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileText, Library, Plus, Search, Trash2, Upload } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../../lib/api';
import type {
  AuthUser,
  MaterialSubject,
  SchoolClass,
  StudyMaterialRecord,
} from '../../types/school';

const SUBJECTS: Array<'All' | MaterialSubject> = [
  'All',
  'English Grammar',
  'Science',
  'Mathematics',
  'Social Science',
  'General Knowledge',
  'Kannada',
  'Hindi',
  'Computer Science',
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function StudyMaterialsModule({ user }: { user: AuthUser }) {
  const canUpload = user.role === 'teacher' || user.role === 'admin';
  const [materials, setMaterials] = useState<StudyMaterialRecord[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [activeSubject, setActiveSubject] = useState<'All' | MaterialSubject>('All');
  const [filterClassId, setFilterClassId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Upload Form
  const [classId, setClassId] = useState('');
  const [subject, setSubject] = useState<MaterialSubject>('English Grammar');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    if (canUpload) {
      apiRequest<{ classes: SchoolClass[] }>('/api/classes')
        .then((res) => setClasses(res.classes))
        .catch(() => {});
    }
  }, [canUpload]);

  const loadMaterials = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeSubject !== 'All') params.set('subject', activeSubject);
      if (filterClassId && canUpload) params.set('class_id', filterClassId);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{ materials: StudyMaterialRecord[] }>(
        `/api/study-materials?${params.toString()}`
      );
      setMaterials(res.materials);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load study materials.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeSubject, filterClassId, search, canUpload]);

  useEffect(() => {
    loadMaterials();
  }, [loadMaterials]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setFeedback({ type: 'error', text: 'Please select a PDF document to upload.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      if (classId) fd.append('class_id', classId);
      fd.append('subject', subject);
      fd.append('title', title.trim());
      fd.append('description', description.trim());
      fd.append('file', file);

      await apiRequest('/api/study-materials', { method: 'POST', formData: fd });
      setTitle('');
      setDescription('');
      setFile(null);
      setShowForm(false);
      setFeedback({ type: 'success', text: 'Study material PDF uploaded successfully.' });
      loadMaterials();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownload = async (item: StudyMaterialRecord) => {
    try {
      await downloadAuthenticatedFile(
        `/api/files/materials/${item.file_filename}`,
        item.file_original_name || `${item.title}.pdf`
      );
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Download failed.',
      });
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/study-materials/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'success', text: 'Study material removed.' });
      loadMaterials();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove study material.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Digital Study Materials & PDF Notes</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Class-wise notes covering English Grammar, Science, Mathematics, Social Science, and
            General Knowledge
          </p>
        </div>

        {canUpload && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap self-start cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Close Form' : 'Upload Study Material'}</span>
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {canUpload && showForm && (
        <form
          onSubmit={handleUpload}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">Upload New PDF Study Resource</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Subject</label>
              <select
                value={subject}
                onChange={(e) => setSubject(e.target.value as MaterialSubject)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {SUBJECTS.filter((s) => s !== 'All').map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Target Class
              </label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">All Classes (General Resource)</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} - {c.section}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Chapter 3: Metals and Non-Metals Complete Notes"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Description</label>
            <textarea
              required
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly summarize the topics covered in this PDF..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              PDF Document (Required, max 10 MB)
            </label>
            <label className="flex items-center gap-3 px-4 py-3 border border-dashed border-slate-300 rounded-lg hover:border-blue-400 cursor-pointer bg-slate-50/70">
              <Upload className="w-4 h-4 text-blue-700 shrink-0" />
              <span className="text-xs text-slate-600 truncate">
                {file ? file.name : 'Choose a PDF file to upload...'}
              </span>
              <input
                type="file"
                required
                accept="application/pdf,.pdf"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              {submitting ? 'Uploading...' : 'Upload PDF'}
            </button>
          </div>
        </form>
      )}

      {/* Subject Tabs & Search */}
      <div className="space-y-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {SUBJECTS.map((subj) => (
            <button
              key={subj}
              type="button"
              onClick={() => setActiveSubject(subj)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeSubject === subj
                  ? 'bg-white text-blue-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {subj}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes by chapter, topic, or subject..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>
          {canUpload && (
            <select
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} - {c.section}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Material Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-36 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : materials.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Library className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700">No study materials found</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {materials.map((item) => {
            const canDeleteThis =
              user.role === 'admin' ||
              (user.role === 'teacher' && item.uploaded_by_name === user.name);
            return (
              <article
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5">
                    <span className="font-semibold text-blue-700">{item.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.class_name || 'All Classes'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatBytes(item.file_size)}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{item.description}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span className="truncate max-w-[180px]">{item.uploaded_by_name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleDownload(item)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </button>
                    {canDeleteThis && (
                      <button
                        type="button"
                        onClick={() => handleDelete(item.id)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        aria-label="Delete study material"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

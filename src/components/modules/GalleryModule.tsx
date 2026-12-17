import React, { useCallback, useEffect, useState } from 'react';
import { Images, Plus, Trash2, Upload, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AuthUser, GalleryCategory, GalleryItem } from '../../types/school';
import { GalleryImage } from '../SchoolArtwork';

const CATEGORIES: Array<'All' | GalleryCategory> = [
  'All',
  'School Functions',
  'Annual Day',
  'Independence Day',
  'Republic Day',
  'Sports Activities',
  'Cultural Programmes',
  'Classroom Activities',
  'Educational Trips',
];

export function GalleryModule({ user }: { user: AuthUser | null }) {
  const isAdmin = user?.role === 'admin';
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [activeCategory, setActiveCategory] = useState<'All' | GalleryCategory>('All');
  const [selectedItem, setSelectedItem] = useState<GalleryItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Admin upload form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<GalleryCategory>('School Functions');
  const [eventDate, setEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);

  const loadGallery = useCallback(async () => {
    setLoading(true);
    try {
      const qs =
        activeCategory !== 'All' ? `?category=${encodeURIComponent(activeCategory)}` : '';
      const res = await apiRequest<{ items: GalleryItem[] }>(`/api/gallery${qs}`);
      setItems(res.items);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load gallery.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeCategory]);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photo) {
      setFeedback({ type: 'error', text: 'Please select a photograph (JPEG, PNG, or WebP).' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('title', title.trim());
      fd.append('category', category);
      fd.append('event_date', eventDate);
      fd.append('description', description.trim());
      fd.append('photo', photo);

      await apiRequest('/api/gallery', { method: 'POST', formData: fd });
      setTitle('');
      setDescription('');
      setPhoto(null);
      setShowForm(false);
      setFeedback({ type: 'success', text: 'Photograph added to school gallery.' });
      loadGallery();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Photo upload failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/gallery/${id}`, { method: 'DELETE' });
      if (selectedItem?.id === id) setSelectedItem(null);
      setFeedback({ type: 'success', text: 'Photograph deleted from gallery.' });
      loadGallery();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete photograph.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">School Photo Gallery</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Celebrations, national days, sports meets, classroom labs, and educational excursions at
            SBR Public School
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap self-start cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? 'Close Upload' : 'Upload Photograph'}</span>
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

      {isAdmin && showForm && (
        <form
          onSubmit={handleUpload}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">Upload New Campus Photograph</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Photo Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Science Exhibition Prize Distribution"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as GalleryCategory)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Event Date</label>
              <input
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Caption / Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the school event or moment..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Photograph File (JPEG, PNG, or WebP, max 8 MB)
            </label>
            <label className="flex items-center gap-3 px-4 py-3 border border-dashed border-slate-300 rounded-lg hover:border-blue-400 cursor-pointer bg-slate-50/70">
              <Upload className="w-4 h-4 text-blue-700 shrink-0" />
              <span className="text-xs text-slate-600 truncate">
                {photo ? photo.name : 'Select an image file from your device...'}
              </span>
              <input
                type="file"
                required
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setPhoto(e.target.files?.[0] || null)}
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
              {submitting ? 'Uploading...' : 'Publish Photo'}
            </button>
          </div>
        </form>
      )}

      {/* Category Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setActiveCategory(cat)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeCategory === cat
                ? 'bg-white text-blue-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Gallery Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Images className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700">No photographs in this category yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => (
            <article
              key={item.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between"
            >
              <button
                type="button"
                onClick={() => setSelectedItem(item)}
                className="text-left block w-full cursor-pointer group"
              >
                <GalleryImage
                  imageUrl={item.image_url}
                  title={item.title}
                  category={item.category}
                  className="w-full aspect-[4/3]"
                />
                <div className="p-4">
                  <p className="text-xs text-slate-500 tabular-nums">
                    {item.category} · {item.event_date}
                  </p>
                  <h3 className="mt-1 text-sm font-bold text-slate-900 group-hover:text-blue-800">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </button>

              {isAdmin && (
                <div className="px-4 pb-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="bg-white rounded-xl max-w-2xl w-full overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div>
                <p className="text-xs font-semibold text-blue-700">
                  {selectedItem.category} · {selectedItem.event_date}
                </p>
                <h3 className="text-base font-bold text-slate-900">{selectedItem.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close preview"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <GalleryImage
              imageUrl={selectedItem.image_url}
              title={selectedItem.title}
              category={selectedItem.category}
              className="w-full aspect-[16/10]"
            />
            <div className="p-5">
              <p className="text-sm text-slate-700 leading-relaxed">{selectedItem.description}</p>
              <p className="mt-2 text-xs text-slate-400">
                Published by {selectedItem.uploaded_by}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

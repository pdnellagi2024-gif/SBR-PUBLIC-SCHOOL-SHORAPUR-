import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Edit3, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  AuthUser,
  NotificationCategory,
  NotificationRecord,
  SchoolClass,
} from '../../types/school';

const CATEGORIES: Array<'All' | NotificationCategory> = [
  'All',
  'School Announcement',
  'Examination',
  'Holiday',
  'Meeting',
  'Admission',
  'Important Info',
];

export function NotificationsModule({ user }: { user: AuthUser | null }) {
  const canPublish = user?.role === 'teacher' || user?.role === 'admin';
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [activeCategory, setActiveCategory] = useState<'All' | NotificationCategory>('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<NotificationCategory>('School Announcement');
  const [targetAudience, setTargetAudience] = useState<'All' | 'Students' | 'Teachers' | 'Class'>(
    'All'
  );
  const [classId, setClassId] = useState('');
  const [isPinned, setIsPinned] = useState(false);

  useEffect(() => {
    if (canPublish) {
      apiRequest<{ classes: SchoolClass[] }>('/api/classes')
        .then((res) => {
          setClasses(res.classes);
          if (res.classes.length > 0) setClassId(String(res.classes[0].id));
        })
        .catch(() => {});
    }
  }, [canPublish]);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeCategory !== 'All') params.set('category', activeCategory);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{ notifications: NotificationRecord[] }>(
        `/api/notifications?${params.toString()}`
      );
      setItems(res.notifications);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load notifications.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeCategory, search]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setMessage('');
    setCategory('School Announcement');
    setTargetAudience('All');
    setIsPinned(false);
    setShowForm(false);
  };

  const startEdit = (n: NotificationRecord) => {
    setEditingId(n.id);
    setTitle(n.title);
    setMessage(n.message);
    setCategory(n.category);
    setTargetAudience(n.target_audience);
    if (n.class_id) setClassId(String(n.class_id));
    setIsPinned(n.is_pinned === 1);
    setShowForm(true);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const payload = {
        title: title.trim(),
        message: message.trim(),
        category,
        target_audience: targetAudience,
        class_id: targetAudience === 'Class' ? Number(classId) : null,
        is_pinned: user?.role === 'admin' ? isPinned : false,
      };
      if (editingId) {
        await apiRequest(`/api/notifications/${editingId}`, {
          method: 'PUT',
          body: payload,
        });
        setFeedback({ type: 'success', text: 'Notification updated and synced with the Home Page.' });
      } else {
        await apiRequest('/api/notifications', {
          method: 'POST',
          body: payload,
        });
        setFeedback({ type: 'success', text: 'Notification published successfully.' });
      }
      resetForm();
      loadNotifications();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save notification.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    setFeedback(null);
    try {
      await apiRequest(`/api/notifications/${id}`, { method: 'DELETE' });
      if (editingId === id) resetForm();
      setFeedback({ type: 'success', text: 'Notification deleted.' });
      loadNotifications();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete notification.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">School Notifications & Circulars</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Official school announcements, examination updates, holiday notices, admissions, and PTM circulars
          </p>
        </div>

        {canPublish && (
          <button
            type="button"
            onClick={() => {
              if (showForm) {
                resetForm();
              } else {
                setEditingId(null);
                setShowForm(true);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap self-start cursor-pointer"
          >
            {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showForm ? 'Close Form' : 'Publish Notification'}</span>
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

      {canPublish && showForm && (
        <form
          onSubmit={handlePublish}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">
            {editingId ? 'Edit School Notice' : 'Compose New School Notice'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as NotificationCategory)}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Target Audience
              </label>
              <select
                value={targetAudience}
                onChange={(e) =>
                  setTargetAudience(e.target.value as 'All' | 'Students' | 'Teachers' | 'Class')
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="All">All (Public School Notice — Appears on Home Page)</option>
                <option value="Students">Students Only</option>
                <option value="Teachers">Faculty Only</option>
                <option value="Class">Specific Class</option>
              </select>
            </div>

            {targetAudience === 'Class' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Class</label>
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} - {c.section}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Admissions Open for 2026-2027 Academic Session"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-600 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Notice Details
            </label>
            <textarea
              required
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write the complete official circular text..."
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-600 outline-none"
            />
          </div>

          {user?.role === 'admin' && (
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Pin to top of Home Page Announcements</span>
            </label>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              {submitting ? 'Saving...' : editingId ? 'Update Notice' : 'Publish Notice'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeCategory === cat
                  ? 'bg-white text-blue-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search circulars..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:border-blue-600 outline-none"
          />
        </div>
      </div>

      {/* Notices Feed */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <Bell className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700">No notifications match this filter</p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {items.map((n) => {
            const canManageThis =
              user?.role === 'admin' || (user?.role === 'teacher' && n.published_by_name === user.name);
            return (
              <article
                key={n.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-blue-700">{n.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{n.created_at.slice(0, 10)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {n.target_audience === 'Class' && n.class_name
                        ? `Class ${n.class_name}`
                        : `Audience: ${n.target_audience}`}
                    </span>
                    {n.is_pinned === 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                          <Pin className="w-3 h-3" />
                          <span>Pinned</span>
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{n.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{n.message}</p>
                  <p className="text-xs text-slate-400 pt-1">
                    Issued by {n.published_by_name}
                  </p>
                </div>

                {canManageThis && (
                  <div className="flex items-center gap-1.5 self-start shrink-0">
                    <button
                      type="button"
                      onClick={() => startEdit(n)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(n.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

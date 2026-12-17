import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Building2,
  Check,
  Clock,
  Edit3,
  ExternalLink,
  Globe,
  GraduationCap,
  HeartHandshake,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trophy,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AuthUser, SchoolInfo } from '../../types/school';
import { CampusHeroArtwork, SchoolEmblem } from '../SchoolArtwork';

const OFFICIAL_WEBSITE_URL = 'https://sites.google.com/view/sbrschoolshorapur/home';

const NINE_SCHOOL_PILLARS = [
  {
    number: '01',
    title: 'Academic Excellence',
    icon: GraduationCap,
    description:
      'Strong conceptual foundations across Mathematics, Science, Languages, Social Studies, and Computer Education, supported by regular assessments and structured exam preparation.',
  },
  {
    number: '02',
    title: 'Holistic Development',
    icon: HeartHandshake,
    description:
      'Education that goes beyond textbooks—nurturing intellectual curiosity, moral integrity, social harmony, compassion, and responsible citizenship.',
  },
  {
    number: '03',
    title: 'Safe Residential Campus',
    icon: ShieldCheck,
    description:
      'A disciplined, caring, and secure residential and day-scholar campus in Hasnapur, Shorapur, where every child’s well-being and daily routine are attentively guided.',
  },
  {
    number: '04',
    title: 'Experienced and Dedicated Faculty',
    icon: Users,
    description:
      'Committed educators who mentor students with patience, subject mastery, and consistent academic guidance across Montessori, Primary, and High School levels.',
  },
  {
    number: '05',
    title: 'Quality Education',
    icon: BookOpen,
    description:
      'High teaching standards anchored in the Sharnbasveshwar Vidya Vardhak Sangha’s century-long tradition of accessible, value-based learning.',
  },
  {
    number: '06',
    title: 'Individual Attention',
    icon: UserCheck,
    description:
      'Focused mentoring that identifies each student’s strengths and learning needs, ensuring steady academic progress and personal confidence.',
  },
  {
    number: '07',
    title: 'Sports and Extracurricular Activities',
    icon: Trophy,
    description:
      'Active participation in outdoor sports, athletics, yoga, music, art, cultural programmes, Annual Day celebrations, and educational excursions.',
  },
  {
    number: '08',
    title: 'English Communication Skills',
    icon: MessageSquareText,
    description:
      'Dedicated emphasis on spoken and written English fluency, reading habits, elocution, and stage confidence from the foundational years onward.',
  },
  {
    number: '09',
    title: 'Personality Development',
    icon: Sparkles,
    description:
      'Character building, leadership opportunities, teamwork, discipline, and self-reliance that prepare students for bright futures in higher education and life.',
  },
];

const SANGHA_HERITAGE_MILESTONES = [
  'Founded in 1903 by the Sharnbasveshwar Vidya Vardhak Sangha, inspired by the teachings of Mahadasohi Sri Sharnbasveshwar on compassion, social harmony, equality, and selfless service.',
  'Established the first public library in Kalaburagi to spread knowledge and open access to learning.',
  'Founded the first Kannada-medium girls’ school in the region, pioneering women’s empowerment through education.',
  'Expanded into higher education institutions across Arts, Science, and Commerce, followed by Management and Engineering programmes.',
  'Culminated in the establishment of Sharnbasva University—continuing over a century of transformative, value-based education across Kalyana Karnataka.',
];

export function AboutSchoolModule({ user }: { user: AuthUser | null }) {
  const isAdmin = user?.role === 'admin';
  const [info, setInfo] = useState<SchoolInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Editable draft state
  const [draft, setDraft] = useState<SchoolInfo | null>(null);
  const [facilitiesText, setFacilitiesText] = useState('');
  const [activitiesText, setActivitiesText] = useState('');
  const [achievementsText, setAchievementsText] = useState('');
  const [uploadingAsset, setUploadingAsset] = useState<'poster' | 'logo' | null>(null);

  const loadAbout = useCallback(() => {
    setLoading(true);
    setFeedback(null);
    apiRequest<{ schoolInfo: SchoolInfo }>('/api/about')
      .then((res) => {
        setInfo(res.schoolInfo);
        setDraft(res.schoolInfo);
        setFacilitiesText(res.schoolInfo.facilities.join('\n'));
        setActivitiesText(res.schoolInfo.academic_activities.join('\n'));
        setAchievementsText((res.schoolInfo.achievements || []).join('\n'));
      })
      .catch((err) =>
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Unable to load school information.',
        })
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadAbout();
  }, [loadAbout]);

  const startEditing = () => {
    if (!info) return;
    setDraft({ ...info });
    setFacilitiesText(info.facilities.join('\n'));
    setActivitiesText(info.academic_activities.join('\n'));
    setAchievementsText((info.achievements || []).join('\n'));
    setEditing(true);
    setFeedback(null);
  };

  const handleAssetUpload = async (
    kind: 'poster' | 'logo',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !draft) return;
    setUploadingAsset(kind);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('photo', file);
      const res = await apiRequest<{ photo_url: string }>('/api/uploads/photo', {
        method: 'POST',
        formData: fd,
      });
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              ...(kind === 'poster' ? { poster_url: res.photo_url } : { logo_url: res.photo_url }),
            }
          : prev
      );
      setFeedback({
        type: 'success',
        text:
          kind === 'poster'
            ? 'New school poster uploaded. Click "Save School Information" to apply it across the app.'
            : 'New school logo uploaded. Click "Save School Information" to apply it across the app.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : `Unable to upload school ${kind}.`,
      });
    } finally {
      setUploadingAsset(null);
      e.target.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        ...draft,
        facilities: facilitiesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        academic_activities: activitiesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        achievements: achievementsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await apiRequest<{ schoolInfo: SchoolInfo }>('/api/about', {
        method: 'PUT',
        body: payload,
      });
      setInfo(res.schoolInfo);
      setDraft(res.schoolInfo);
      setAchievementsText((res.schoolInfo.achievements || []).join('\n'));
      setEditing(false);
      setFeedback({
        type: 'success',
        text: 'School information updated successfully and synced across all portals.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save school details.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-44 bg-white border border-slate-200 rounded-xl animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!info) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <p className="text-sm text-slate-600">
          {feedback?.text || 'School information is currently unavailable.'}
        </p>
        <button
          type="button"
          onClick={loadAbout}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const phoneDigits = (info.phone || '7795315210').replace(/[^0-9]/g, '') || '7795315210';
  const whatsappDigits =
    (info.whatsapp || info.phone || '7795315210').replace(/[^0-9]/g, '') || '7795315210';
  const whatsappUrl = `https://wa.me/${whatsappDigits.length === 10 ? `91${whatsappDigits}` : whatsappDigits}`;
  const websiteUrl = info.website?.startsWith('http') ? info.website : OFFICIAL_WEBSITE_URL;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">About Our School</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Institutional heritage since 1903, vision & mission, core pillars, facilities, and
            official contact details
          </p>
        </div>

        {isAdmin && !editing && (
          <button
            type="button"
            onClick={startEditing}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg whitespace-nowrap self-start cursor-pointer"
          >
            <Edit3 className="w-4 h-4" />
            <span>Edit School Information</span>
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

      {editing && draft ? (
        <form
          onSubmit={handleSave}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <h3 className="text-base font-bold text-slate-900">Update Official School Information</h3>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              aria-label="Cancel editing"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Official Poster & Logo Media Manager */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="space-y-2.5">
              <p className="text-xs font-bold text-slate-800">Official School Poster (Home & Login Header)</p>
              <div className="rounded-lg border border-slate-200 bg-white overflow-hidden aspect-[16/7] flex items-center justify-center">
                <img
                  src={draft.poster_url || '/assets/sbr-poster.png'}
                  alt="School Poster Preview"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingAsset === 'poster' ? 'Uploading...' : 'Upload New Poster'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handleAssetUpload('poster', e)}
                    disabled={uploadingAsset !== null}
                    className="hidden"
                  />
                </label>
                {draft.poster_url && draft.poster_url !== '/assets/sbr-poster.png' && (
                  <button
                    type="button"
                    onClick={() => setDraft({ ...draft, poster_url: '' })}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Default Poster</span>
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-bold text-slate-800">Official School Logo (Emblem & Reports)</p>
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-full border border-slate-200 bg-white p-1 overflow-hidden flex items-center justify-center shrink-0">
                  <img
                    src={draft.logo_url || '/assets/sbr-logo.png'}
                    alt="School Logo Preview"
                    className="w-full h-full object-contain rounded-full"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingAsset === 'logo' ? 'Uploading...' : 'Upload New Logo'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleAssetUpload('logo', e)}
                      disabled={uploadingAsset !== null}
                      className="hidden"
                    />
                  </label>
                  {draft.logo_url && draft.logo_url !== '/assets/sbr-logo.png' && (
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, logo_url: '' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Default Logo</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Short Name</label>
              <input
                type="text"
                required
                value={draft.school_name}
                onChange={(e) => setDraft({ ...draft, school_name: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Official School Name
              </label>
              <input
                type="text"
                required
                value={draft.full_name}
                onChange={(e) => setDraft({ ...draft, full_name: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                School Motto
              </label>
              <input
                type="text"
                value={draft.motto || ''}
                onChange={(e) => setDraft({ ...draft, motto: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Location</label>
              <input
                type="text"
                required
                value={draft.location}
                onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Heritage / Established Year
              </label>
              <input
                type="text"
                value={draft.established_year}
                onChange={(e) => setDraft({ ...draft, established_year: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Trust / Affiliation
              </label>
              <input
                type="text"
                value={draft.affiliation}
                onChange={(e) => setDraft({ ...draft, affiliation: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              About Our School
            </label>
            <textarea
              rows={4}
              required
              value={draft.about}
              onChange={(e) => setDraft({ ...draft, about: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                School Vision
              </label>
              <textarea
                rows={3}
                required
                value={draft.vision}
                onChange={(e) => setDraft({ ...draft, vision: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                School Mission
              </label>
              <textarea
                rows={3}
                required
                value={draft.mission}
                onChange={(e) => setDraft({ ...draft, mission: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Principal Name
              </label>
              <input
                type="text"
                value={draft.principal_name}
                onChange={(e) => setDraft({ ...draft, principal_name: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Principal Qualification
              </label>
              <input
                type="text"
                value={draft.principal_qualification}
                onChange={(e) => setDraft({ ...draft, principal_qualification: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Principal’s Message
            </label>
            <textarea
              rows={3}
              value={draft.principal_message}
              onChange={(e) => setDraft({ ...draft, principal_message: e.target.value })}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                School Facilities (one per line)
              </label>
              <textarea
                rows={5}
                value={facilitiesText}
                onChange={(e) => setFacilitiesText(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                School Activities (one per line)
              </label>
              <textarea
                rows={5}
                value={activitiesText}
                onChange={(e) => setActivitiesText(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                School Achievements (one per line)
              </label>
              <textarea
                rows={5}
                value={achievementsText}
                onChange={(e) => setAchievementsText(e.target.value)}
                placeholder="Enter key academic, sports, or institutional achievements..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Contact Number
              </label>
              <input
                type="text"
                value={draft.phone}
                onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                WhatsApp Number
              </label>
              <input
                type="text"
                value={draft.whatsapp || ''}
                onChange={(e) => setDraft({ ...draft, whatsapp: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Email</label>
              <input
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Official Website
              </label>
              <input
                type="text"
                value={draft.website}
                onChange={(e) => setDraft({ ...draft, website: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Complete Campus Address
              </label>
              <input
                type="text"
                value={draft.address}
                onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Working Days & Hours
              </label>
              <input
                type="text"
                value={draft.office_hours}
                onChange={(e) => setDraft({ ...draft, office_hours: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Weekly Holiday
              </label>
              <input
                type="text"
                value={draft.weekly_holiday || ''}
                onChange={(e) => setDraft({ ...draft, weekly_holiday: e.target.value })}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving Changes...' : 'Save School Information'}</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-6">
          {/* Institutional Identity & 1903 Heritage Header */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <div className="flex items-center gap-3.5 mb-3">
                <SchoolEmblem className="w-16 h-16 shrink-0" logoUrl={info.logo_url} />
                <div>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-slate-950 tracking-tight leading-snug">
                    {info.full_name}
                  </h3>
                  <p className="text-sm font-bold text-blue-800 mt-0.5">
                    “{info.motto || 'Quality Education, Strong Values, Bright Futures.'}”
                  </p>
                </div>
              </div>
              <p className="text-xs font-medium text-slate-500 mb-4">
                {info.location} · Heritage Since {info.established_year || '1903'} ·{' '}
                {info.affiliation}
              </p>
              <h4 className="text-sm font-bold text-slate-900 mb-2">
                Our Educational & Philanthropic Heritage (Since 1903)
              </h4>
              <p className="text-sm text-slate-600 leading-relaxed">{info.about}</p>
            </div>
            <div className="lg:col-span-5">
              <CampusHeroArtwork />
            </div>
          </section>

          {/* Sangha Heritage Milestones */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center gap-2 mb-4">
              <Award className="w-5 h-5 text-blue-700" />
              <h3 className="text-base font-bold text-slate-900">
                Sharnbasveshwar Vidya Vardhak Sangha — Milestones of Service
              </h3>
            </div>
            <ul className="space-y-2.5">
              {SANGHA_HERITAGE_MILESTONES.map((milestone, i) => (
                <li key={i} className="flex items-start gap-2.5 text-sm text-slate-700 leading-relaxed">
                  <Check className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                  <span>{milestone}</span>
                </li>
              ))}
            </ul>
          </section>

          {/* Vision & Mission */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-blue-950">Our Vision</h3>
              <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">{info.vision}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-blue-950">Our Mission</h3>
              <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">{info.mission}</p>
            </div>
          </section>

          {/* All 9 Required Key Pillars of About Our School */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="mb-5">
              <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
                Why Choose Sharnbasva Residential Public School
              </p>
              <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                Our Nine Pillars of Excellence & Student Growth
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {NINE_SCHOOL_PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <div
                    key={pillar.number}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:border-blue-300 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-mono font-bold text-slate-400">
                        {pillar.number}
                      </span>
                    </div>
                    <h4 className="mt-3 text-sm font-bold text-slate-900">{pillar.title}</h4>
                    <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
                      {pillar.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Principal's Message */}
          {info.principal_message && (
            <section className="bg-blue-950 text-white rounded-xl p-6 lg:p-8">
              <p className="text-xs font-semibold text-blue-200">From the Desk of the Principal</p>
              <h3 className="mt-1 text-xl font-bold tracking-tight">Principal’s Message</h3>
              <p className="mt-4 text-sm sm:text-base text-blue-100 leading-relaxed max-w-4xl">
                “{info.principal_message}”
              </p>
              <div className="mt-5 pt-4 border-t border-blue-800/70">
                <p className="text-sm font-bold text-white">{info.principal_name}</p>
                <p className="text-xs text-blue-200">{info.principal_qualification}</p>
              </div>
            </section>
          )}

          {/* School Facilities & Academic Activities */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-slate-900 mb-4">Campus Facilities</h3>
              <ul className="space-y-2.5">
                {info.facilities.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <Check className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-base font-bold text-slate-900 mb-4">
                School Activities & Programmes
              </h3>
              <ul className="space-y-2.5">
                {info.academic_activities.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700">
                    <Building2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* School Achievements */}
          {info.achievements && info.achievements.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center gap-2 mb-4">
                <Trophy className="w-5 h-5 text-amber-600" />
                <h3 className="text-base font-bold text-slate-900">School Achievements & Recognition</h3>
              </div>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {info.achievements.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50/50 border border-amber-100 text-sm text-slate-800"
                  >
                    <Award className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Clickable Contact Us Directory */}
          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
              <h3 className="text-base font-bold text-slate-900">Contact Us</h3>
              <a
                href={websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Official Website</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 text-sm">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                <div>
                  <p className="text-xs font-semibold text-slate-500">School Address</p>
                  <p className="mt-0.5 text-slate-800">{info.address}</p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Phone className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                <div>
                  <p className="text-xs font-semibold text-slate-500">Contact & WhatsApp</p>
                  <a
                    href={`tel:${phoneDigits}`}
                    className="mt-0.5 block font-semibold text-blue-800 hover:underline tabular-nums"
                  >
                    Phone: {info.phone}
                  </a>
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline tabular-nums"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp: {info.whatsapp || info.phone}</span>
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-500">Email</p>
                  <a
                    href={`mailto:${info.email}`}
                    className="mt-0.5 block font-semibold text-blue-800 hover:underline break-all"
                  >
                    {info.email}
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                <div>
                  <p className="text-xs font-semibold text-slate-500">Working Hours</p>
                  <p className="mt-0.5 text-slate-800 font-medium">{info.office_hours}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Weekly Holiday: {info.weekly_holiday || 'Monday'}
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

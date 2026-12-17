import React, { useEffect, useMemo, useState } from 'react';
import { Download, Eye, FilePenLine, Plus, Search, Users } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AuthUser, SchoolClass, StudentRecord } from '../../types/school';
import { PrintOfficialLetterhead, PrintPdfButtons } from '../PrintToolbar';

interface StudentsListModuleProps {
  user: AuthUser;
  onViewProfile: (studentId: number) => void;
  onEditStudent: (studentId: number) => void;
  onAddStudent?: () => void;
}

export function StudentsListModule({
  user,
  onViewProfile,
  onEditStudent,
  onAddStudent,
}: StudentsListModuleProps) {
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedClassName, setSelectedClassName] = useState('All');
  const [selectedSection, setSelectedSection] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('All');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, stuRes] = await Promise.all([
        apiRequest<{ classes: SchoolClass[] }>('/api/classes'),
        apiRequest<{ students: StudentRecord[] }>('/api/students'),
      ]);
      setClasses(clsRes.classes);
      setStudents(stuRes.students);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load students list.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const uniqueClassNames = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const c of classes) {
      if (!seen.has(c.name)) {
        seen.add(c.name);
        ordered.push(c.name);
      }
    }
    return ordered;
  }, [classes]);

  const uniqueSections = useMemo(() => {
    const set = new Set<string>();
    for (const c of classes) {
      if (selectedClassName === 'All' || c.name === selectedClassName) {
        set.add(c.section);
      }
    }
    return Array.from(set).sort();
  }, [classes, selectedClassName]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (selectedClassName !== 'All' && s.class_name !== selectedClassName) return false;
      if (selectedSection !== 'All' && (s.section || '') !== selectedSection) return false;
      if (selectedStatus !== 'All' && (s.status || 'Active') !== selectedStatus) return false;
      if (q) {
        const hay = [
          s.admission_number || s.student_code,
          s.full_name,
          s.father_name || s.guardian_name || '',
          s.mother_name || '',
          s.guardian_phone || '',
          s.student_mobile || '',
          s.email || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, search, selectedClassName, selectedSection, selectedStatus]);

  const matchingClassId = useMemo(() => {
    if (selectedClassName === 'All') return undefined;
    const match = classes.find(
      (c) => c.name === selectedClassName && (selectedSection === 'All' || c.section === selectedSection)
    );
    return match?.id;
  }, [classes, selectedClassName, selectedSection]);

  const handleExportCsv = () => {
    const headers = [
      'Admission Number',
      'Login ID',
      'Student Name',
      'Father Name',
      'Mother Name',
      'Class',
      'Section',
      'Roll Number',
      'Date of Birth',
      'Gender',
      'Parent Mobile',
      'Student Mobile',
      'Email',
      'Admission Date',
      'Academic Year',
      'Status',
    ];
    const escapeCell = (val: unknown) => {
      const str = String(val ?? '');
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const rows = filteredStudents.map((s) =>
      [
        s.admission_number || s.student_code,
        s.student_code,
        s.full_name,
        s.father_name || s.guardian_name || '',
        s.mother_name || '',
        s.class_name || '',
        s.section || '',
        s.roll_number || '',
        s.dob || '',
        s.gender || '',
        s.guardian_phone || '',
        s.student_mobile || '',
        s.email || '',
        s.admission_date || '',
        s.academic_year || '',
        s.status || 'Active',
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      selectedClassName !== 'All'
        ? `SBR_Students_${selectedClassName.replace(/\s+/g, '_')}.csv`
        : 'SBR_Students_List.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const filterSummary = [
    selectedClassName !== 'All' ? `Class: ${selectedClassName}` : 'All Classes',
    selectedSection !== 'All' ? `Section: ${selectedSection}` : 'All Sections',
    `Total Students: ${filteredStudents.length}`,
  ].join(' · ');

  return (
    <div className="space-y-6">
      <PrintOfficialLetterhead
        title={selectedClassName === 'All' ? 'Complete Students List' : `Students List — ${selectedClassName}`}
        subtitle={filterSummary}
      />

      {/* Header + Print/PDF */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Students List</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Search, filter class-wise and section-wise, inspect profiles, edit records, or export official PDF
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'admin' && onAddStudent && (
            <button
              type="button"
              onClick={onAddStudent}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Student</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredStudents.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <PrintPdfButtons
            reportType={matchingClassId ? 'class-students' : 'students-list'}
            params={{
              class_id: matchingClassId,
              section: selectedSection !== 'All' ? selectedSection : undefined,
            }}
            filename={
              matchingClassId
                ? `SBR_Students_${selectedClassName.replace(/\s+/g, '_')}.pdf`
                : 'SBR_Complete_Students_List.pdf'
            }
            pdfLabel="Export PDF"
            printLabel="Print List"
            onError={(msg) => setError(msg)}
          />
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800 no-print">
          {error}
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by student name, admission number, or father's name..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              value={selectedClassName}
              onChange={(e) => {
                setSelectedClassName(e.target.value);
                setSelectedSection('All');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="All">All Classes (Montessori – Class 10)</option>
              {uniqueClassNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={selectedSection}
              onChange={(e) => setSelectedSection(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="All">All Sections</option>
              {uniqueSections.map((sec) => (
                <option key={sec} value={sec}>
                  Section {sec}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="All">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Transferred">Transferred</option>
              <option value="Inactive">Inactive</option>
              <option value="Passed Out">Passed Out</option>
            </select>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <Users className="w-3.5 h-3.5 text-blue-700" />
            Showing <strong className="tabular-nums">{filteredStudents.length}</strong> of{' '}
            <strong className="tabular-nums">{students.length}</strong> student records
          </span>
          {(search || selectedClassName !== 'All' || selectedSection !== 'All' || selectedStatus !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedClassName('All');
                setSelectedSection('All');
                setSelectedStatus('All');
              }}
              className="text-blue-700 hover:text-blue-900 font-semibold cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Mobile Cards (< md) */}
      <div className="md:hidden space-y-3 no-print">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-center text-sm text-slate-500">
            Loading student records...
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            {students.length === 0
              ? 'No student records available. Click Add Student to create a new record.'
              : 'No students found matching the selected filters.'}
          </div>
        ) : (
          filteredStudents.map((s) => (
            <div
              key={s.id}
              className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-mono font-semibold text-blue-700">
                    {s.admission_number || s.student_code}
                  </p>
                  <p className="text-sm font-bold text-slate-900 truncate">{s.full_name}</p>
                  <p className="text-xs text-slate-600">
                    {s.class_name} – Sec {s.section} · Roll #{s.roll_number}
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold shrink-0 ${
                    (s.status || 'Active') === 'Active' ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {s.status || 'Active'}
                </span>
              </div>
              <div className="text-xs text-slate-600 space-y-0.5">
                <p>Father: {s.father_name || s.guardian_name || '—'}</p>
                <p>Contact: {s.guardian_phone || s.student_mobile || '—'}</p>
                {s.email && <p className="break-all">Email: {s.email}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onViewProfile(s.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-xs font-semibold cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Profile</span>
                </button>
                {user.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => onEditStudent(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <FilePenLine className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Desktop & Print Students Table */}
      <div className="hidden md:block print:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-left text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <th className="py-3 px-3 whitespace-nowrap">Adm. No.</th>
                <th className="py-3 px-3 whitespace-nowrap">Student Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Father&apos;s Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Mother&apos;s Name</th>
                <th className="py-3 px-3 whitespace-nowrap">Class</th>
                <th className="py-3 px-3 whitespace-nowrap">Sec</th>
                <th className="py-3 px-3 whitespace-nowrap">DOB</th>
                <th className="py-3 px-3 whitespace-nowrap">Gender</th>
                <th className="py-3 px-3 whitespace-nowrap">Contact &amp; Email</th>
                <th className="py-3 px-3 whitespace-nowrap">Adm. Date</th>
                <th className="py-3 px-3 whitespace-nowrap">Status</th>
                <th className="py-3 px-3 text-right whitespace-nowrap no-print">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-sm text-slate-500">
                    Loading student records...
                  </td>
                </tr>
              ) : filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-sm text-slate-500">
                    {students.length === 0
                      ? 'No student records available. Click Add Student to create a new record.'
                      : 'No students found matching the selected filters.'}
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono text-xs font-semibold text-blue-800 whitespace-nowrap">
                      {s.admission_number || s.student_code}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                      {s.full_name}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {s.father_name || s.guardian_name || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {s.mother_name || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 font-medium whitespace-nowrap">
                      {s.class_name}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{s.section}</td>
                    <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                      {s.dob || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {s.gender || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      <p>{s.guardian_phone || s.student_mobile || '—'}</p>
                      {s.email && <p className="text-[11px] text-slate-500 font-sans">{s.email}</p>}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                      {s.admission_date || '—'}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold ${
                          (s.status || 'Active') === 'Active'
                            ? 'text-emerald-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {s.status || 'Active'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap no-print">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewProfile(s.id)}
                          title="View Student Profile"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Profile</span>
                        </button>
                        {user.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() => onEditStudent(s.id)}
                            title="Edit Student Information"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <FilePenLine className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

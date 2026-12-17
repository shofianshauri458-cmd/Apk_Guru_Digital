import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import type { AppDatabase, AttendanceRecord, GradeRecord, SchoolClass, Student, Teacher } from '../types';
import {
  buildStudentExportRow,
  buildStudentTemplateRow,
  computeFinalScoreAndPredicate,
  generateInternalId,
  getNormRowVal,
  upsertAttendanceBatch,
  validateScoreInput,
  validateStudentImportRows,
} from '../utils/calculations';
import { exportToCsv, exportToExcel, parseSpreadsheetFile } from '../utils/documents';

type DataCategory = 'students' | 'teachers' | 'classes' | 'grades' | 'attendance';

interface ImportExportViewProps {
  db: AppDatabase;
  canWrite: boolean;
  onCommitStudents: (students: Student[]) => void;
  onCommitTeachers: (teachers: Teacher[]) => void;
  onCommitClasses: (classes: SchoolClass[]) => void;
  onCommitGrades: (grades: GradeRecord[]) => void;
  onCommitAttendance: (attendance: AttendanceRecord[]) => void;
}

export const ImportExportView: React.FC<ImportExportViewProps> = ({
  db,
  canWrite,
  onCommitStudents,
  onCommitTeachers,
  onCommitClasses,
  onCommitGrades,
  onCommitAttendance,
}) => {
  const [category, setCategory] = useState<DataCategory>('students');
  const [exportClassId, setExportClassId] = useState('ALL');
  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState<Array<Record<string, unknown>>>([]);
  const [previewSummary, setPreviewSummary] = useState<{
    validCount: number;
    errorCount: number;
    duplicateCount: number;
    errors: Array<{ rowNumber: number; name: string; reason: string }>;
    readyStudents?: Student[];
    readyTeachers?: Teacher[];
    readyClasses?: SchoolClass[];
    readyGrades?: GradeRecord[];
    readyAttendance?: AttendanceRecord[];
  } | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [parseError, setParseError] = useState('');

  useEffect(() => {
    if (exportClassId !== 'ALL' && !db.classes.some((c) => c.id === exportClassId)) {
      setExportClassId('ALL');
    }
  }, [db.classes, exportClassId]);

  const templates: Record<DataCategory, Array<Record<string, string | number>>> = {
    students: [buildStudentTemplateRow(db.classes[0]?.name ?? 'X.1')],
    teachers: [
      { 'Nama Lengkap': 'Contoh Guru, S.Pd.', NIP: '199101012020011001', NUPTK: '', 'Jenis Kelamin': 'P', 'Mata Pelajaran': db.school.subjects[0] ?? 'Matematika', Jabatan: 'Guru Mapel', 'Status Kepegawaian': 'PNS', Email: 'contoh@sekolah.sch.id', 'No HP': '0812345678' },
    ],
    classes: [
      { Tingkat: 'X', 'Nama Kelas': 'X.1', Jurusan: '', 'Tahun Pelajaran': db.school.activeYear, Kapasitas: 36 },
    ],
    grades: [
      { 'Nama Siswa': db.students[0]?.fullName ?? 'Adinda Putri Maharani', Kelas: db.classes[0]?.name ?? 'X.1', 'Mata Pelajaran': db.school.subjects[0] ?? 'Matematika', NH1: 85, NH2: 88, NH3: 84, PTS: 86, PAS: 89 },
    ],
    attendance: [
      { 'Nama Siswa': db.students[0]?.fullName ?? 'Adinda Putri Maharani', Kelas: db.classes[0]?.name ?? 'X.1', Tanggal: new Date().toISOString().slice(0, 10), Status: 'H', Keterangan: '' },
    ],
  };

  const handleDownloadTemplate = async (format: 'xlsx' | 'csv') => {
    if (format === 'xlsx') {
      await exportToExcel(`Template_${category}`, `Template_${category}.xlsx`, templates[category]);
    } else {
      await exportToCsv(`Template_${category}.csv`, templates[category]);
    }
  };

  const handleExportData = async (format: 'xlsx' | 'csv') => {
    let rows: Array<Record<string, string | number>> = [];
    const getClassName = (id: string) => db.classes.find((c) => c.id === id)?.name ?? '';

    if (category === 'students') {
      rows = db.students
        .filter((s) => exportClassId === 'ALL' || s.classId === exportClassId)
        .map((s) => buildStudentExportRow(s, getClassName(s.classId)));
    } else if (category === 'teachers') {
      rows = db.teachers.map((t) => ({
        NIP: t.nip,
        NUPTK: t.nuptk,
        'Nama Lengkap': t.fullName,
        'Mata Pelajaran': t.subject,
        Jabatan: t.position,
        'Status Kepegawaian': t.employmentStatus,
        Email: t.email,
        'No HP': t.phone,
        Aktif: t.isActive ? 'Ya' : 'Tidak',
      }));
    } else if (category === 'classes') {
      rows = db.classes.map((c) => ({
        Tingkat: c.gradeLevel,
        'Nama Kelas': c.name,
        Jurusan: c.major,
        'Tahun Pelajaran': c.academicYear,
        Kapasitas: c.capacity,
      }));
    } else if (category === 'grades') {
      rows = db.grades
        .filter((g) => exportClassId === 'ALL' || g.classId === exportClassId)
        .map((g) => ({
          'Nama Siswa': db.students.find((s) => s.id === g.studentId)?.fullName ?? g.studentId,
          Kelas: getClassName(g.classId),
          'Mata Pelajaran': g.subject,
          NH1: g.nh1 ?? '',
          NH2: g.nh2 ?? '',
          NH3: g.nh3 ?? '',
          PTS: g.pts ?? '',
          PAS: g.pas ?? '',
          'Nilai Akhir': g.finalScore,
          Predikat: g.predicate,
          Keterangan: g.passed ? 'Tuntas' : 'Belum Tuntas',
        }));
    } else {
      rows = db.attendance
        .filter((a) => exportClassId === 'ALL' || a.classId === exportClassId)
        .map((a) => ({
          'Nama Siswa': db.students.find((s) => s.id === a.studentId)?.fullName ?? a.studentId,
          Kelas: getClassName(a.classId),
          Tanggal: a.date,
          Status: a.status,
          Keterangan: a.note,
        }));
    }

    if (rows.length === 0) {
      rows = templates[category];
    }

    if (format === 'xlsx') {
      await exportToExcel(`Export_${category}`, `Export_${category}_${db.school.activeYear.replace('/', '-')}.xlsx`, rows);
    } else {
      await exportToCsv(`Export_${category}_${db.school.activeYear.replace('/', '-')}.csv`, rows);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCommitMessage('');
    setParseError('');
    setFileName(file.name);
    let parsed: Array<Record<string, unknown>>;
    try {
      parsed = await parseSpreadsheetFile(file);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV. Pastikan format file valid.');
      setRawRows([]);
      setPreviewSummary(null);
      return;
    }
    setRawRows(parsed);

    if (category === 'students') {
      const res = validateStudentImportRows(parsed, db.students, db.classes);
      setPreviewSummary({
        validCount: res.validRows.length,
        errorCount: res.errors.length,
        duplicateCount: res.duplicateCount,
        errors: res.errors,
        readyStudents: res.validRows,
      });
    } else if (category === 'teachers') {
      const now = new Date().toISOString();
      const existingNames = new Set(db.teachers.map((t) => t.fullName.toLowerCase()));
      const ready: Teacher[] = [];
      const errs: Array<{ rowNumber: number; name: string; reason: string }> = [];
      let dup = 0;

      parsed.forEach((r, idx) => {
        const name = getNormRowVal(r, ['Nama Lengkap', 'Nama Guru', 'Nama', 'nama', 'fullname', 'name']);
        const subj = getNormRowVal(r, ['Mata Pelajaran', 'Mapel', 'subject', 'mapel']);
        if (!name || !subj) {
          errs.push({ rowNumber: idx + 2, name: name || '(Kosong)', reason: 'Nama Lengkap dan Mata Pelajaran wajib diisi.' });
          return;
        }
        if (existingNames.has(name.toLowerCase())) {
          dup++;
          errs.push({ rowNumber: idx + 2, name, reason: 'Guru sudah terdaftar.' });
          return;
        }
        existingNames.add(name.toLowerCase());
        ready.push({
          id: generateInternalId('GUR'),
          nip: getNormRowVal(r, ['NIP', 'nip']),
          nuptk: getNormRowVal(r, ['NUPTK', 'nuptk']),
          fullName: name,
          birthPlace: '',
          birthDate: '',
          gender: getNormRowVal(r, ['Jenis Kelamin', 'Gender', 'gender']).toUpperCase().startsWith('P') ? 'P' : 'L',
          address: '',
          phone: getNormRowVal(r, ['No HP', 'Telepon', 'Phone', 'phone', 'nohp']),
          email: getNormRowVal(r, ['Email', 'email']),
          lastEducation: 'S1',
          employmentStatus: (() => {
            const val = getNormRowVal(r, ['Status Kepegawaian', 'Status', 'employmentStatus']);
            return (['PNS', 'PPPK', 'GTY', 'Honorer'].includes(val) ? val : 'PNS') as Teacher['employmentStatus'];
          })(),
          subject: subj,
          position: getNormRowVal(r, ['Jabatan', 'position']) || 'Guru Mapel',
          photoUrl: '',
          username: name.toLowerCase().replace(/[^a-z0-9]+/g, '.'),
          isActive: true,
          version: 1,
          updatedAt: now,
        });
      });
      setPreviewSummary({ validCount: ready.length, errorCount: errs.length, duplicateCount: dup, errors: errs, readyTeachers: ready });
    } else if (category === 'classes') {
      const now = new Date().toISOString();
      const existingNames = new Set(db.classes.map((c) => c.name.trim().toLowerCase()));
      const ready: SchoolClass[] = [];
      const errs: Array<{ rowNumber: number; name: string; reason: string }> = [];
      let dup = 0;

      parsed.forEach((r, idx) => {
        const lvl = getNormRowVal(r, ['Tingkat', 'Level', 'gradeLevel', 'tingkat']).toUpperCase();
        const classNameVal = getNormRowVal(r, ['Nama Kelas', 'Kelas', 'nama kelas', 'Nama', 'name']);
        const majorVal = getNormRowVal(r, ['Jurusan', 'Major', 'major', 'jurusan']);
        if (!['X', 'XI', 'XII'].includes(lvl)) {
          errs.push({ rowNumber: idx + 2, name: classNameVal || '(Kosong)', reason: 'Tingkat kelas wajib X, XI, atau XII.' });
          return;
        }
        if (!classNameVal) {
          errs.push({ rowNumber: idx + 2, name: '(Kosong)', reason: 'Nama Kelas wajib diisi (contoh: X.1).' });
          return;
        }
        if (existingNames.has(classNameVal.toLowerCase())) {
          dup++;
          errs.push({ rowNumber: idx + 2, name: classNameVal, reason: 'Nama kelas sudah terdaftar.' });
          return;
        }
        existingNames.add(classNameVal.toLowerCase());
        const capStr = getNormRowVal(r, ['Kapasitas', 'Capacity', 'capacity', 'kapasitas']);
        ready.push({
          id: generateInternalId('CLS'),
          gradeLevel: lvl as 'X' | 'XI' | 'XII',
          major: majorVal,
          name: classNameVal,
          academicYear: getNormRowVal(r, ['Tahun Pelajaran', 'Academic Year', 'academicYear']) || db.school.activeYear,
          capacity: Number(capStr) || 36,
          homeroomTeacherId: '',
          version: 1,
          updatedAt: now,
        });
      });
      setPreviewSummary({ validCount: ready.length, errorCount: errs.length, duplicateCount: dup, errors: errs, readyClasses: ready });
    } else if (category === 'grades') {
      const now = new Date().toISOString();
      const ready: GradeRecord[] = [];
      const errs: Array<{ rowNumber: number; name: string; reason: string }> = [];
      parsed.forEach((r, idx) => {
        const sName = getNormRowVal(r, ['Nama Siswa', 'Nama', 'studentName', 'nama']);
        const subj = getNormRowVal(r, ['Mata Pelajaran', 'Mapel', 'subject', 'mapel']);
        const st = db.students.find((s) => s.fullName.toLowerCase() === sName.toLowerCase());
        if (!st || !subj) {
          errs.push({ rowNumber: idx + 2, name: sName || '(Kosong)', reason: 'Siswa tidak ditemukan atau Mapel kosong.' });
          return;
        }
        const parseScore = (key: string) => {
          const val = getNormRowVal(r, [key]);
          const check = validateScoreInput(val);
          return check.valid ? check.parsed : null;
        };
        const nh1 = parseScore('NH1');
        const nh2 = parseScore('NH2');
        const nh3 = parseScore('NH3');
        const pts = parseScore('PTS');
        const pas = parseScore('PAS');
        const calc = computeFinalScoreAndPredicate({ nh1, nh2, nh3, pts, pas }, db.school.gradingFormula);
        ready.push({
          id: `${st.id}_${subj}_${db.school.activeYear}_${db.school.activeSemester}`,
          studentId: st.id,
          classId: st.classId,
          subject: subj,
          teacherId: '',
          academicYear: db.school.activeYear,
          semester: db.school.activeSemester,
          nh1, nh2, nh3, pts, pas,
          finalScore: calc.finalScore,
          predicate: calc.predicate,
          passed: calc.passed,
          version: 1,
          updatedAt: now,
        });
      });
      setPreviewSummary({ validCount: ready.length, errorCount: errs.length, duplicateCount: 0, errors: errs, readyGrades: ready });
    } else {
      const readyItems: Array<{
        studentId: string;
        classId: string;
        date: string;
        status: 'H' | 'S' | 'I' | 'A' | 'T';
        note: string;
        recordedBy: string;
        academicYear: string;
        semester: AppDatabase['school']['activeSemester'];
      }> = [];
      const errs: Array<{ rowNumber: number; name: string; reason: string }> = [];
      parsed.forEach((r, idx) => {
        const sName = getNormRowVal(r, ['Nama Siswa', 'Nama', 'studentName', 'nama']);
        const date = getNormRowVal(r, ['Tanggal', 'Date', 'date', 'tanggal']);
        const status = getNormRowVal(r, ['Status', 'status']).toUpperCase() || 'H';
        const st = db.students.find((s) => s.fullName.toLowerCase() === sName.toLowerCase());
        if (!st || !date || !['H', 'S', 'I', 'A', 'T'].includes(status)) {
          errs.push({ rowNumber: idx + 2, name: sName || '(Kosong)', reason: 'Siswa, tanggal, atau status (H/S/I/A/T) tidak valid.' });
          return;
        }
        readyItems.push({
          studentId: st.id,
          classId: st.classId,
          date,
          status: status as 'H' | 'S' | 'I' | 'A' | 'T',
          note: getNormRowVal(r, ['Keterangan', 'Note', 'note', 'keterangan']),
          recordedBy: 'Import Excel/CSV',
          academicYear: db.school.activeYear,
          semester: db.school.activeSemester,
        });
      });
      const merged = upsertAttendanceBatch(db.attendance, readyItems);
      setPreviewSummary({ validCount: readyItems.length, errorCount: errs.length, duplicateCount: 0, errors: errs, readyAttendance: merged });
    }
  };

  const handleCommitImport = () => {
    if (!previewSummary || !canWrite) return;
    if (category === 'students' && previewSummary.readyStudents?.length) {
      onCommitStudents(previewSummary.readyStudents);
    } else if (category === 'teachers' && previewSummary.readyTeachers?.length) {
      onCommitTeachers(previewSummary.readyTeachers);
    } else if (category === 'classes' && previewSummary.readyClasses?.length) {
      onCommitClasses(previewSummary.readyClasses);
    } else if (category === 'grades' && previewSummary.readyGrades?.length) {
      onCommitGrades(previewSummary.readyGrades);
    } else if (category === 'attendance' && previewSummary.readyAttendance?.length) {
      onCommitAttendance(previewSummary.readyAttendance);
    }
    setCommitMessage(`${previewSummary.validCount} baris data ${category} berhasil disimpan dalam satu transaksi.`);
    setPreviewSummary(null);
    setRawRows([]);
    setFileName('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Import & Export Excel (.XLSX) / CSV
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Unduh template resmi, pratinjau file import dengan validasi kolom & deteksi data ganda sebelum menyimpan.
        </p>
      </div>

      {parseError && (
        <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {parseError}
        </div>
      )}

      {/* Category Selector */}
      <div className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/70">
          {(
            [
              ['students', 'Data Siswa'],
              ['teachers', 'Data Guru'],
              ['classes', 'Data Kelas'],
              ['grades', 'Data Nilai'],
              ['attendance', 'Data Absensi'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setCategory(key);
                setPreviewSummary(null);
                setRawRows([]);
                setCommitMessage('');
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
                category === key ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter kelas saat export"
          value={exportClassId}
          onChange={(e) => setExportClassId(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-xs"
        >
          <option value="ALL">Semua Kelas</option>
          {db.classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Export & Template */}
        <section className="glass-surface rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Download Template & Export Data
          </h2>
          <div className="space-y-3">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">1. Unduh Template Kosong (Siap Diisi)</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => handleDownloadTemplate('xlsx')} className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white/60">
                <Download className="w-4 h-4" />
                <span>Template Excel (.xlsx)</span>
              </button>
              <button type="button" onClick={() => handleDownloadTemplate('csv')} className="px-4 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-white/60">
                <Download className="w-4 h-4" />
                <span>Template CSV (.csv)</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Urutan kolom:{' '}
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {Object.keys(templates[category][0] ?? {}).map((col, idx) => `${idx + 1}. ${col}`).join(', ')}
              </span>
            </p>
          </div>

          <div className="pt-4 border-t border-slate-200/70 dark:border-slate-700/60 space-y-3">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">2. Export Data Sekolah Tersimpan</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => handleExportData('xlsx')} className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export Data ke Excel (.xlsx)</span>
              </button>
              <button type="button" onClick={() => handleExportData('csv')} className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4" />
                <span>Export Data ke CSV</span>
              </button>
            </div>
          </div>
        </section>

        {/* Import Section */}
        <section className="glass-surface rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Import & Validasi File (.XLSX / .CSV)
            </h2>
            {(fileName || previewSummary || parseError || commitMessage) && (
              <button
                type="button"
                onClick={() => {
                  setFileName('');
                  setRawRows([]);
                  setPreviewSummary(null);
                  setParseError('');
                  setCommitMessage('');
                }}
                className="px-3 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Kosongkan Pratinjau</span>
              </button>
            )}
          </div>
          {!canWrite ? (
            <p className="text-sm text-amber-600">Akun Anda tidak memiliki izin melakukan import data master.</p>
          ) : (
            <>
              <label className="w-full p-6 rounded-2xl border-2 border-dashed border-blue-400/60 hover:border-blue-600 bg-blue-500/5 flex flex-col items-center justify-center gap-2 cursor-pointer text-center">
                <Upload className="w-7 h-7 text-blue-600" />
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {fileName ? `File dipilih: ${fileName}` : 'Pilih File .xlsx atau .csv untuk Preview & Validasi'}
                </span>
                <span className="text-xs text-slate-500">Data akan divalidasi dan dideteksi duplikatnya sebelum disimpan.</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>

              {commitMessage && (
                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{commitMessage}</span>
                </div>
              )}

              {previewSummary && (
                <div className="space-y-3 pt-2">
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                      <span className="block font-mono text-lg font-bold">{previewSummary.validCount}</span>
                      <span>Valid Siap Simpan</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-red-500/10 text-red-700 dark:text-red-300">
                      <span className="block font-mono text-lg font-bold">{previewSummary.errorCount}</span>
                      <span>Gagal Validasi</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
                      <span className="block font-mono text-lg font-bold">{previewSummary.duplicateCount}</span>
                      <span>Data Ganda</span>
                    </div>
                  </div>

                  {previewSummary.errors.length > 0 && (
                    <div className="max-h-32 overflow-y-auto rounded-xl bg-red-500/5 border border-red-500/20 p-3 text-xs space-y-1">
                      {previewSummary.errors.map((err, i) => (
                        <p key={i} className="text-red-700 dark:text-red-300">
                          Baris {err.rowNumber} ({err.name}): {err.reason}
                        </p>
                      ))}
                    </div>
                  )}

                  {rawRows.length > 0 && (
                    <p className="text-xs text-slate-500">
                      Total baris dibaca dari file: {rawRows.length} baris.
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={previewSummary.validCount === 0}
                    onClick={handleCommitImport}
                    className="w-full py-2.5 px-4 rounded-xl bg-blue-600 disabled:opacity-50 hover:bg-blue-700 text-white text-sm font-semibold"
                  >
                    Konfirmasi & Simpan {previewSummary.validCount} Data Valid
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};

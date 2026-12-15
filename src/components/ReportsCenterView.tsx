import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  FileSpreadsheet,
  FileText,
  PenTool,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppDatabase, ReportSignatureConfig, UserAccount } from '../types';
import {
  buildOverallGradeReportRows,
  computeAttendanceStats,
  formatCombinedNisNisn,
} from '../utils/calculations';
import { exportOfficialPdf, exportToCsv, exportToExcel, exportWordDocument } from '../utils/documents';

type ReportCode =
  | 'A_GURU'
  | 'B_SISWA'
  | 'C_SISWA_KELAS'
  | 'D_WALI_KELAS'
  | 'E_ABSEN_HARIAN'
  | 'F_ABSEN_BULANAN'
  | 'G_ABSEN_SEMESTER'
  | 'H_NILAI_HARIAN'
  | 'I_NILAI_PTS'
  | 'J_NILAI_PAS'
  | 'K_REKAP_NILAI'
  | 'L_NILAI_KESELURUHAN'
  | 'M_PERANGKAT'
  | 'N_AKTIVITAS';

const REPORT_TYPES: Array<{ code: ReportCode; label: string; adminOnly?: boolean }> = [
  { code: 'A_GURU', label: 'A. Laporan Data Guru' },
  { code: 'B_SISWA', label: 'B. Laporan Data Siswa' },
  { code: 'C_SISWA_KELAS', label: 'C. Laporan Siswa Per Kelas' },
  { code: 'D_WALI_KELAS', label: 'D. Laporan Wali Kelas' },
  { code: 'E_ABSEN_HARIAN', label: 'E. Laporan Absensi Harian' },
  { code: 'F_ABSEN_BULANAN', label: 'F. Laporan Absensi Bulanan' },
  { code: 'G_ABSEN_SEMESTER', label: 'G. Laporan Absensi Semester' },
  { code: 'H_NILAI_HARIAN', label: 'H. Laporan Nilai Harian' },
  { code: 'I_NILAI_PTS', label: 'I. Laporan Nilai PTS' },
  { code: 'J_NILAI_PAS', label: 'J. Laporan Nilai PAS/ASAS' },
  { code: 'K_REKAP_NILAI', label: 'K. Laporan Rekap Nilai' },
  { code: 'L_NILAI_KESELURUHAN', label: 'L. Laporan Nilai Keseluruhan (H1–H3, PTS, PAS, Ranking)' },
  { code: 'M_PERANGKAT', label: 'M. Laporan Perangkat Pembelajaran' },
  { code: 'N_AKTIVITAS', label: 'N. Laporan Aktivitas Pengguna', adminOnly: true },
];

interface SignaturePadCanvasProps {
  label: string;
  value?: string;
  onChange: (dataUrl: string) => void;
}

const SignaturePadCanvas: React.FC<SignaturePadCanvasProps> = ({ label, value, onChange }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!value) return;
    const img = new Image();
    img.onload = () => {
      const ratio = Math.min(canvas.width / img.width, canvas.height / img.height, 1);
      const drawW = img.width * ratio;
      const drawH = img.height * ratio;
      const offsetX = (canvas.width - drawW) / 2;
      const offsetY = (canvas.height - drawH) / 2;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
    };
    img.src = value;
  }, [value]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore on environments that do not support pointer capture
    }
    drawingRef.current = true;
    const pt = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    onChange(canvas.toDataURL('image/png'));
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    onChange('');
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onChange(String(reader.result ?? ''));
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</span>
        <div className="flex items-center gap-1.5">
          <label className="px-2.5 py-1 rounded-lg border border-slate-300/70 dark:border-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-white/80 dark:hover:bg-slate-800/80">
            <Upload className="w-3 h-3" />
            <span>Upload PNG</span>
            <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleUploadImage} className="hidden" />
          </label>
          <button
            type="button"
            onClick={clearCanvas}
            className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-rose-500/20"
          >
            <Eraser className="w-3 h-3" />
            <span>Bersihkan</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-300/80 dark:border-slate-600 overflow-hidden relative">
        <canvas
          ref={canvasRef}
          width={360}
          height={110}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="w-full h-24 touch-none select-none cursor-crosshair block"
          aria-label={label}
        />
        <span className="pointer-events-none absolute bottom-1.5 right-2.5 text-[10px] text-slate-400">
          Gambar tanda tangan di area ini
        </span>
      </div>

      {value && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/70 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/60">
          <div className="flex items-center gap-2 min-w-0">
            <img src={value} alt={`Preview ${label}`} className="h-8 w-auto bg-white rounded px-1 object-contain" />
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 truncate">
              <Check className="w-3 h-3 shrink-0" />
              <span>Tanda tangan aktif</span>
            </span>
          </div>
          <button
            type="button"
            onClick={clearCanvas}
            aria-label={`Hapus ${label}`}
            className="p-1 rounded hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};

interface ReportsCenterViewProps {
  db: AppDatabase;
  currentUser: UserAccount;
  onUpdateSignature?: (signature: ReportSignatureConfig) => void;
}

function buildDefaultSignature(db: AppDatabase, currentUser: UserAccount): ReportSignatureConfig {
  const saved = db.school.reportSignature;
  const formattedToday = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return {
    city: saved?.city ?? (db.school.reportFooterCity || db.school.city || ''),
    dateLabel: saved?.dateLabel?.trim() || formattedToday,
    leftTopText: saved?.leftTopText ?? 'Mengetahui,',
    leftTitle: saved?.leftTitle ?? 'Kepala Sekolah',
    leftName: saved?.leftName ?? db.school.principalName,
    leftNip: saved?.leftNip ?? (db.school.principalNip || '-'),
    leftSignatureUrl: saved?.leftSignatureUrl ?? '',
    rightTitle: saved?.rightTitle ?? 'Penyusun Laporan',
    rightName: saved?.rightName ?? currentUser.fullName,
    rightNip: saved?.rightNip ?? (currentUser.nip || '-'),
    rightSignatureUrl: saved?.rightSignatureUrl ?? '',
  };
}

export const ReportsCenterView: React.FC<ReportsCenterViewProps> = ({
  db,
  currentUser,
  onUpdateSignature,
}) => {
  const availableReports = REPORT_TYPES.filter((r) => !r.adminOnly || currentUser.role === 'admin');
  const [selectedReport, setSelectedReport] = useState<ReportCode>('A_GURU');
  const [selectedClassId, setSelectedClassId] = useState(db.classes[0]?.id ?? '');
  const [selectedSubject, setSelectedSubject] = useState(db.school.subjects[0] ?? '');
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));

  const [editingSignature, setEditingSignature] = useState(false);
  const [confirmClearSignature, setConfirmClearSignature] = useState(false);
  const [signature, setSignature] = useState<ReportSignatureConfig>(() =>
    buildDefaultSignature(db, currentUser)
  );

  useEffect(() => {
    if (!editingSignature) {
      setSignature(buildDefaultSignature(db, currentUser));
    }
  }, [
    editingSignature,
    db.school.reportSignature,
    db.school.principalName,
    db.school.principalNip,
    db.school.reportFooterCity,
    db.school.city,
    currentUser.fullName,
    currentUser.nip,
  ]);

  useEffect(() => {
    if (!editingSignature) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingSignature(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingSignature]);

  useEffect(() => {
    if (db.classes.length === 0) {
      if (selectedClassId !== '') setSelectedClassId('');
    } else if (!db.classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(db.classes[0].id);
    }
  }, [db.classes, selectedClassId]);

  useEffect(() => {
    if (db.school.subjects.length === 0) {
      if (selectedSubject !== '') setSelectedSubject('');
    } else if (!db.school.subjects.includes(selectedSubject)) {
      setSelectedSubject(db.school.subjects[0]);
    }
  }, [db.school.subjects, selectedSubject]);

  const getClassName = (id: string) => db.classes.find((c) => c.id === id)?.name ?? '-';
  const getTeacherName = (id: string) => db.teachers.find((t) => t.id === id)?.fullName ?? '-';

  const reportPayload = useMemo(() => {
    const className = getClassName(selectedClassId);
    const classStudents = db.students.filter((s) => s.classId === selectedClassId);

    switch (selectedReport) {
      case 'A_GURU':
        return {
          title: 'LAPORAN DATA GURU',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'NIP', 'Nama Lengkap', 'Mapel', 'Jabatan', 'Status'],
          rows: db.teachers.map((t, i) => [i + 1, t.nip || '-', t.fullName, t.subject, t.position, t.isActive ? 'Aktif' : 'Nonaktif']),
        };
      case 'B_SISWA':
        return {
          title: 'LAPORAN DATA INDUK SISWA',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Total ${db.students.length} siswa`,
          headers: ['No', 'ID Internal', 'NIS/NISN', 'Nama Lengkap', 'L/P', 'Kelas', 'Status'],
          rows: db.students.map((s, i) => [i + 1, s.id, formatCombinedNisNisn(s.nis, s.nisn) || '-', s.fullName, s.gender, getClassName(s.classId), s.status]),
        };
      case 'C_SISWA_KELAS':
        return {
          title: `LAPORAN SISWA KELAS ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Wali Kelas: ${getTeacherName(db.classes.find((c) => c.id === selectedClassId)?.homeroomTeacherId ?? '')}`,
          headers: ['No', 'NIS/NISN', 'Nama Lengkap', 'L/P', 'Orang Tua', 'Status'],
          rows: classStudents.map((s, i) => [i + 1, formatCombinedNisNisn(s.nis, s.nisn) || '-', s.fullName, s.gender, s.parentName || '-', s.status]),
        };
      case 'D_WALI_KELAS':
        return {
          title: 'LAPORAN PENETAPAN WALI KELAS',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Kelas', 'Tingkat', 'Jurusan', 'Wali Kelas', 'Kapasitas'],
          rows: db.classes.map((c, i) => [i + 1, c.name, c.gradeLevel, c.major, getTeacherName(c.homeroomTeacherId), c.capacity]),
        };
      case 'E_ABSEN_HARIAN': {
        const recs = db.attendance.filter((a) => a.classId === selectedClassId && a.date === selectedDate);
        return {
          title: `LAPORAN ABSENSI HARIAN KELAS ${className.toUpperCase()}`,
          subtitle: `Tanggal ${selectedDate}`,
          headers: ['No', 'Nama Siswa', 'Status', 'Keterangan'],
          rows: classStudents.map((s, i) => {
            const r = recs.find((a) => a.studentId === s.id);
            return [i + 1, s.fullName, r?.status ?? '-', r?.note ?? '-'];
          }),
        };
      }
      case 'F_ABSEN_BULANAN': {
        const recs = db.attendance.filter((a) => a.classId === selectedClassId && a.date.startsWith(selectedMonth));
        return {
          title: `LAPORAN ABSENSI BULANAN KELAS ${className.toUpperCase()}`,
          subtitle: `Bulan ${selectedMonth}`,
          headers: ['No', 'Nama Siswa', 'H', 'S', 'I', 'A', 'T', '% Hadir'],
          rows: classStudents.map((s, i) => {
            const st = computeAttendanceStats(recs.filter((r) => r.studentId === s.id));
            return [i + 1, s.fullName, st.H, st.S, st.I, st.A, st.T, `${st.presentRate}%`];
          }),
        };
      }
      case 'G_ABSEN_SEMESTER': {
        const recs = db.attendance.filter((a) => a.classId === selectedClassId && a.semester === db.school.activeSemester);
        return {
          title: `LAPORAN ABSENSI SEMESTER ${db.school.activeSemester.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear}`,
          headers: ['No', 'Nama Siswa', 'H', 'S', 'I', 'A', 'T', '% Hadir'],
          rows: classStudents.map((s, i) => {
            const st = computeAttendanceStats(recs.filter((r) => r.studentId === s.id));
            return [i + 1, s.fullName, st.H, st.S, st.I, st.A, st.T, `${st.presentRate}%`];
          }),
        };
      }
      case 'H_NILAI_HARIAN': {
        const recs = db.grades.filter((g) => g.classId === selectedClassId && g.subject === selectedSubject);
        return {
          title: `LAPORAN NILAI HARIAN ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Nama Siswa', 'NH1', 'NH2', 'NH3'],
          rows: classStudents.map((s, i) => {
            const g = recs.find((x) => x.studentId === s.id);
            return [i + 1, s.fullName, g?.nh1 ?? '-', g?.nh2 ?? '-', g?.nh3 ?? '-'];
          }),
        };
      }
      case 'I_NILAI_PTS': {
        const recs = db.grades.filter((g) => g.classId === selectedClassId && g.subject === selectedSubject);
        return {
          title: `LAPORAN NILAI PTS ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Nama Siswa', 'Nilai PTS', 'KKM', 'Status'],
          rows: classStudents.map((s, i) => {
            const g = recs.find((x) => x.studentId === s.id);
            const hasPts = g?.pts !== null && g?.pts !== undefined;
            return [
              i + 1,
              s.fullName,
              g?.pts ?? '-',
              db.school.gradingFormula.kkm,
              hasPts ? ((g.pts as number) >= db.school.gradingFormula.kkm ? 'Tuntas' : 'Belum') : '-',
            ];
          }),
        };
      }
      case 'J_NILAI_PAS': {
        const recs = db.grades.filter((g) => g.classId === selectedClassId && g.subject === selectedSubject);
        return {
          title: `LAPORAN NILAI PAS/ASAS ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Nama Siswa', 'Nilai PAS/ASAS', 'KKM', 'Status'],
          rows: classStudents.map((s, i) => {
            const g = recs.find((x) => x.studentId === s.id);
            const hasPas = g?.pas !== null && g?.pas !== undefined;
            return [
              i + 1,
              s.fullName,
              g?.pas ?? '-',
              db.school.gradingFormula.kkm,
              hasPas ? ((g.pas as number) >= db.school.gradingFormula.kkm ? 'Tuntas' : 'Belum') : '-',
            ];
          }),
        };
      }
      case 'K_REKAP_NILAI': {
        const recs = db.grades.filter((g) => g.classId === selectedClassId && g.subject === selectedSubject);
        return {
          title: `LAPORAN REKAP NILAI AKHIR ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `Bobot Harian ${db.school.gradingFormula.dailyWeight}% · PTS ${db.school.gradingFormula.ptsWeight}% · PAS ${db.school.gradingFormula.pasWeight}%`,
          headers: ['No', 'Nama Siswa', 'PTS', 'PAS', 'Nilai Akhir', 'Predikat', 'Keterangan'],
          rows: classStudents.map((s, i) => {
            const g = recs.find((x) => x.studentId === s.id);
            return [i + 1, s.fullName, g?.pts ?? '-', g?.pas ?? '-', g?.finalScore ?? '-', g?.predicate ?? '-', g ? (g.passed ? 'Tuntas' : 'Belum Tuntas') : '-'];
          }),
        };
      }
      case 'L_NILAI_KESELURUHAN': {
        const recs = db.grades.filter((g) => g.classId === selectedClassId && g.subject === selectedSubject);
        const overallRows = buildOverallGradeReportRows({
          students: classStudents,
          grades: recs,
          subject: selectedSubject,
          academicYear: db.school.activeYear,
          semester: db.school.activeSemester,
        });
        return {
          title: `LAPORAN NILAI KESELURUHAN ${selectedSubject.toUpperCase()} — ${className.toUpperCase()}`,
          subtitle: `TA ${db.school.activeYear} · Semester ${db.school.activeSemester} · KKM ${db.school.gradingFormula.kkm} (Harian ${db.school.gradingFormula.dailyWeight}%, PTS ${db.school.gradingFormula.ptsWeight}%, PAS ${db.school.gradingFormula.pasWeight}%)`,
          headers: ['No', 'Nama Siswa', 'H1', 'H2', 'H3', 'PTS', 'PAS', 'Nilai Akhir', 'Ranking', 'Predikat', 'Keterangan'],
          rows: overallRows.map((row, idx) => [
            idx + 1,
            row.studentName,
            row.h1,
            row.h2,
            row.h3,
            row.pts,
            row.pas,
            row.finalScore,
            row.ranking,
            row.predicate,
            row.remark,
          ]),
        };
      }
      case 'M_PERANGKAT':
        return {
          title: 'LAPORAN PERANGKAT PEMBELAJARAN GURU',
          subtitle: `Tahun Pelajaran ${db.school.activeYear} · Semester ${db.school.activeSemester}`,
          headers: ['No', 'Judul Dokumen', 'Kategori', 'Mapel', 'Guru Penyusun', 'Format'],
          rows: db.lessonDocuments.map((d, i) => [i + 1, d.title, d.category, d.subject, d.teacherName, d.fileType]),
        };
      case 'N_AKTIVITAS':
        return {
          title: 'LAPORAN AKTIVITAS PENGGUNA SISTEM',
          subtitle: `Log Audit ${db.school.name}`,
          headers: ['No', 'Waktu', 'Pengguna', 'Peran', 'Modul', 'Aktivitas'],
          rows: db.activityLogs.slice(0, 50).map((l, i) => [
            i + 1,
            new Date(l.createdAt).toLocaleString('id-ID'),
            l.actorName,
            l.actorRole.toUpperCase(),
            l.module,
            l.action,
          ]),
        };
    }
  }, [db, selectedReport, selectedClassId, selectedSubject, selectedDate, selectedMonth]);

  const toObjectRows = () =>
    reportPayload.rows.map((row) => {
      const obj: Record<string, string | number> = {};
      reportPayload.headers.forEach((h, idx) => {
        obj[h] = row[idx] ?? '';
      });
      return obj;
    });

  const handleSaveSignatureDefaults = () => {
    onUpdateSignature?.(signature);
    setEditingSignature(false);
  };

  const handleResetSignature = () => {
    const todayFormatted = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const resetVal: ReportSignatureConfig = {
      city: db.school.reportFooterCity || db.school.city || '',
      dateLabel: todayFormatted,
      leftTopText: 'Mengetahui,',
      leftTitle: 'Kepala Sekolah',
      leftName: db.school.principalName,
      leftNip: db.school.principalNip || '-',
      leftSignatureUrl: '',
      rightTitle: 'Penyusun Laporan',
      rightName: currentUser.fullName,
      rightNip: currentUser.nip || '-',
      rightSignatureUrl: '',
    };
    setSignature(resetVal);
    onUpdateSignature?.(resetVal);
  };

  const handleClearSignature = () => {
    const cleared: ReportSignatureConfig = {
      city: '',
      dateLabel: '',
      leftTopText: '',
      leftTitle: '',
      leftName: '',
      leftNip: '',
      leftSignatureUrl: '',
      rightTitle: '',
      rightName: '',
      rightNip: '',
      rightSignatureUrl: '',
    };
    setSignature(cleared);
    onUpdateSignature?.(cleared);
    setConfirmClearSignature(false);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Pusat Laporan Sekolah (A – N)
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Pratinjau laporan resmi lengkap dengan Kop Sekolah, Logo, dan editor Tanda Tangan, lalu ekspor ke PDF, Excel (.xlsx), CSV, atau Word (.docx).
        </p>
      </div>

      {/* Controls */}
      <div className="glass-surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sm:col-span-2">
          <label htmlFor="rep-type" className="block text-xs font-semibold mb-1">Jenis Laporan</label>
          <select
            id="rep-type"
            value={selectedReport}
            onChange={(e) => setSelectedReport(e.target.value as ReportCode)}
            className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          >
            {availableReports.map((r) => (
              <option key={r.code} value={r.code}>{r.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rep-class" className="block text-xs font-semibold mb-1">Kelas Filter</label>
          <select
            id="rep-class"
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          >
            {db.classes.length === 0 ? (
              <option value="">-- Belum ada kelas --</option>
            ) : (
              db.classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))
            )}
          </select>
        </div>
        <div>
          <label htmlFor="rep-subj" className="block text-xs font-semibold mb-1">Mata Pelajaran</label>
          <select
            id="rep-subj"
            value={selectedSubject}
            onChange={(e) => setSelectedSubject(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
          >
            {db.school.subjects.length === 0 ? (
              <option value="">-- Belum ada mata pelajaran --</option>
            ) : (
              db.school.subjects.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))
            )}
          </select>
        </div>
        {selectedReport === 'E_ABSEN_HARIAN' && (
          <div>
            <label htmlFor="rep-date" className="block text-xs font-semibold mb-1">Tanggal</label>
            <input id="rep-date" type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
          </div>
        )}
        {selectedReport === 'F_ABSEN_BULANAN' && (
          <div>
            <label htmlFor="rep-month" className="block text-xs font-semibold mb-1">Bulan</label>
            <input id="rep-month" type="month" value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono" />
          </div>
        )}
      </div>

      {/* Export Action Buttons */}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() =>
            exportOfficialPdf({
              school: db.school,
              title: reportPayload.title,
              subtitle: reportPayload.subtitle,
              headers: reportPayload.headers,
              rows: reportPayload.rows,
              fileName: `${selectedReport}.pdf`,
              preparedBy: currentUser.fullName,
              signature,
            })
          }
          className="btn-theme-primary px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>Export PDF (Kop Sekolah)</span>
        </button>
        <button
          type="button"
          onClick={() => exportToExcel(selectedReport, `${selectedReport}.xlsx`, toObjectRows())}
          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Export Excel (.xlsx)</span>
        </button>
        <button
          type="button"
          onClick={() => exportToCsv(`${selectedReport}.csv`, toObjectRows())}
          className="px-4 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-2 cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Export CSV</span>
        </button>
        <button
          type="button"
          onClick={() =>
            exportWordDocument({
              school: db.school,
              title: reportPayload.title,
              subtitle: reportPayload.subtitle,
              headers: reportPayload.headers,
              rows: reportPayload.rows,
              fileName: `${selectedReport}.docx`,
              signature,
            })
          }
          className="px-4 py-2.5 rounded-xl bg-white/80 dark:bg-slate-800/80 border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-2 cursor-pointer"
        >
          <FileText className="w-4 h-4" />
          <span>Export Word (.docx)</span>
        </button>
        <button
          type="button"
          onClick={() => setEditingSignature(true)}
          className={`relative z-10 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 border cursor-pointer transition-colors ${
            editingSignature
              ? 'theme-accent-soft'
              : 'bg-white/80 dark:bg-slate-800/80 border-slate-300/70 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-blue-500/50'
          }`}
        >
          <PenTool className="w-4 h-4 theme-accent-text" />
          <span>Edit Tanda Tangan</span>
        </button>
      </div>

      {/* Signature Editor Modal */}
      {editingSignature && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editor Tanda Tangan Laporan"
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setEditingSignature(false);
            }
          }}
        >
          <section className="glossy-v4-panel rounded-3xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200/70 dark:border-white/10">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <PenTool className="w-5 h-5 theme-accent-text" />
                  <span>Edit Tanda Tangan & Pengesahan Laporan</span>
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Perubahan otomatis tampil di pratinjau laporan serta file PDF dan Word (.docx) yang diekspor.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClearSignature(true)}
                  className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Kosongkan Tanda Tangan</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetSignature}
                  className="px-3.5 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-white/70 dark:hover:bg-slate-800/70"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Default</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveSignatureDefaults}
                  className="btn-theme-primary px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Pengaturan TTD</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingSignature(false)}
                  aria-label="Tutup editor tanda tangan"
                  className="p-2 rounded-xl border border-slate-300/70 dark:border-slate-700 hover:bg-white/70 dark:hover:bg-slate-800/70 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="sig-city" className="block text-xs font-semibold mb-1">Kota / Tempat Surat</label>
                <input
                  id="sig-city"
                  type="text"
                  value={signature.city}
                  onChange={(e) => setSignature((prev) => ({ ...prev, city: e.target.value }))}
                  placeholder="Contoh: Karawang"
                  className="w-full px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label htmlFor="sig-date" className="block text-xs font-semibold mb-1">Tanggal Laporan</label>
                <div className="flex gap-2">
                  <input
                    id="sig-date"
                    type="text"
                    value={signature.dateLabel ?? ''}
                    onChange={(e) => setSignature((prev) => ({ ...prev, dateLabel: e.target.value }))}
                    placeholder="13 Desember 2026"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSignature((prev) => ({
                        ...prev,
                        dateLabel: new Date().toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        }),
                      }))
                    }
                    className="px-3 py-2 rounded-xl border border-slate-300/70 dark:border-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Hari Ini
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left Signatory */}
              <div className="glossy-v4-well rounded-2xl p-4 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Penandatangan Kiri (Mengetahui)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sig-left-top" className="block text-xs font-semibold mb-1">Keterangan Atas</label>
                    <input
                      id="sig-left-top"
                      type="text"
                      value={signature.leftTopText}
                      onChange={(e) => setSignature((prev) => ({ ...prev, leftTopText: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sig-left-title" className="block text-xs font-semibold mb-1">Jabatan</label>
                    <input
                      id="sig-left-title"
                      type="text"
                      value={signature.leftTitle}
                      onChange={(e) => setSignature((prev) => ({ ...prev, leftTitle: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sig-left-name" className="block text-xs font-semibold mb-1">Nama Lengkap & Gelar</label>
                    <input
                      id="sig-left-name"
                      type="text"
                      value={signature.leftName}
                      onChange={(e) => setSignature((prev) => ({ ...prev, leftName: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sig-left-nip" className="block text-xs font-semibold mb-1">NIP</label>
                    <input
                      id="sig-left-nip"
                      type="text"
                      value={signature.leftNip}
                      onChange={(e) => setSignature((prev) => ({ ...prev, leftNip: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                    />
                  </div>
                </div>
                <SignaturePadCanvas
                  label="Tanda Tangan Digital (Kiri)"
                  value={signature.leftSignatureUrl}
                  onChange={(dataUrl) => setSignature((prev) => ({ ...prev, leftSignatureUrl: dataUrl }))}
                />
              </div>

              {/* Right Signatory */}
              <div className="glossy-v4-well rounded-2xl p-4 space-y-3">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Penandatangan Kanan (Penyusun / Guru)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="sig-right-title" className="block text-xs font-semibold mb-1">Jabatan / Peran</label>
                    <input
                      id="sig-right-title"
                      type="text"
                      value={signature.rightTitle}
                      onChange={(e) => setSignature((prev) => ({ ...prev, rightTitle: e.target.value }))}
                      placeholder="Penyusun Laporan / Wali Kelas / Guru Mata Pelajaran"
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sig-right-name" className="block text-xs font-semibold mb-1">Nama Lengkap & Gelar</label>
                    <input
                      id="sig-right-name"
                      type="text"
                      value={signature.rightName}
                      onChange={(e) => setSignature((prev) => ({ ...prev, rightName: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="sig-right-nip" className="block text-xs font-semibold mb-1">NIP</label>
                    <input
                      id="sig-right-nip"
                      type="text"
                      value={signature.rightNip}
                      onChange={(e) => setSignature((prev) => ({ ...prev, rightNip: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-300/70 dark:border-slate-700 text-sm font-mono"
                    />
                  </div>
                </div>
                <SignaturePadCanvas
                  label="Tanda Tangan Digital (Kanan)"
                  value={signature.rightSignatureUrl}
                  onChange={(dataUrl) => setSignature((prev) => ({ ...prev, rightSignatureUrl: dataUrl }))}
                />
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Live Print Preview with Kop Sekolah */}
      <div className="glass-surface rounded-3xl p-5 sm:p-8 bg-white/95 dark:bg-slate-900/90 space-y-6">
        <div className="flex flex-col sm:flex-row items-center gap-4 pb-4 border-b-2 border-slate-800 dark:border-slate-500">
          {db.school.logoUrl && (
            <img
              src={db.school.logoUrl}
              alt={`Logo ${db.school.name}`}
              className="w-16 h-16 rounded-xl object-cover bg-white p-1 border shrink-0"
            />
          )}
          <div className="flex-1 text-center">
            <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              {db.school.name || 'Nama Sekolah Belum Diisi'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {db.school.address}, {db.school.district}, {db.school.city}, {db.school.province} {db.school.postalCode}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              NPSN: {db.school.npsn || '-'} · Telp: {db.school.phone || '-'} · Email: {db.school.email || '-'}
            </p>
          </div>
          {db.school.logoUrl && <div className="hidden sm:block w-16 shrink-0" aria-hidden="true" />}
        </div>

        <div className="text-center">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {reportPayload.title}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">{reportPayload.subtitle}</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border border-slate-200 dark:border-slate-700">
            <thead className="bg-blue-700 text-white">
              <tr>
                {reportPayload.headers.map((h) => (
                  <th key={h} className="px-3 py-2.5 font-semibold border border-blue-600">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {reportPayload.rows.length === 0 ? (
                <tr>
                  <td colSpan={reportPayload.headers.length} className="px-4 py-6 text-center text-slate-500">
                    Tidak ada data pada filter yang dipilih.
                  </td>
                </tr>
              ) : (
                reportPayload.rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {r.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2 border-x border-slate-200/70 dark:border-slate-700/70 tabular-nums">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="pt-6 pb-8 border-t border-slate-200/70 dark:border-slate-700/60 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Blok Tanda Tangan Resmi
              </span>
              <button
                type="button"
                onClick={() => setEditingSignature(true)}
                className="relative z-10 px-3 py-1.5 rounded-lg theme-accent-soft border text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:brightness-110 transition-all"
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>Edit Tanda Tangan</span>
              </button>
            </div>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              Klik kotak tanda tangan di bawah untuk mengedit
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8 text-xs text-slate-700 dark:text-slate-300">
            <button
              type="button"
              onClick={() => setEditingSignature(true)}
              aria-label="Edit tanda tangan penandatangan kiri"
              className="text-left rounded-2xl p-3 -m-3 border border-transparent hover:border-blue-500/35 hover:bg-blue-500/5 transition-colors cursor-pointer"
            >
              <p>{signature.leftTopText || 'Mengetahui,'}</p>
              <p>{signature.leftTitle || 'Kepala Sekolah'}</p>
              <div className="h-16 flex items-center my-2">
                {signature.leftSignatureUrl ? (
                  <img
                    src={signature.leftSignatureUrl}
                    alt={`Tanda tangan ${signature.leftName}`}
                    className="h-14 w-auto object-contain bg-white/90 rounded px-1"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 italic no-print">
                    Klik untuk isi tanda tangan
                  </span>
                )}
              </div>
              <p className="font-bold text-slate-900 dark:text-white">{signature.leftName}</p>
              <p className="font-mono">NIP. {signature.leftNip || '-'}</p>
            </button>

            <button
              type="button"
              onClick={() => setEditingSignature(true)}
              aria-label="Edit tanda tangan penandatangan kanan"
              className="sm:text-right flex flex-col sm:items-end text-left rounded-2xl p-3 -m-3 border border-transparent hover:border-blue-500/35 hover:bg-blue-500/5 transition-colors cursor-pointer"
            >
              <p>
                {signature.city || db.school.reportFooterCity || db.school.city},{' '}
                {signature.dateLabel ||
                  new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}
              </p>
              <p>{signature.rightTitle || 'Penyusun Laporan'}</p>
              <div className="h-16 flex items-center sm:justify-end my-2">
                {signature.rightSignatureUrl ? (
                  <img
                    src={signature.rightSignatureUrl}
                    alt={`Tanda tangan ${signature.rightName}`}
                    className="h-14 w-auto object-contain bg-white/90 rounded px-1"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 italic no-print">
                    Klik untuk isi tanda tangan
                  </span>
                )}
              </div>
              <p className="font-bold text-slate-900 dark:text-white">{signature.rightName}</p>
              <p className="font-mono">NIP. {signature.rightNip || '-'}</p>
            </button>
          </div>
        </div>
      </div>
      {confirmClearSignature && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="glass-surface max-w-md w-full rounded-2xl p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Kosongkan Pengaturan Tanda Tangan?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Seluruh isian nama, jabatan, NIP, kota/tanggal, serta gambar tanda tangan kiri dan kanan akan dikosongkan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearSignature(false)}
                className="px-4 py-2 rounded-xl border text-sm"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleClearSignature}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold"
              >
                Ya, Kosongkan TTD
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

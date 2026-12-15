import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignHomeroomTeacher,
  buildOverallGradeReportRows,
  buildStudentExportRow,
  buildStudentTemplateRow,
  computeAttendanceChartByPeriod,
  computeAttendanceStats,
  computeDailyAverage,
  computeDashboardAnalytics,
  computeDashboardSummary,
  computeFinalScoreAndPredicate,
  computeGradeStats,
  computeGradesAnalytics,
  computeStudentsPerClassChart,
  deleteAttendanceByClassAndDate,
  deleteAttendanceRecords,
  detectEditConflict,
  formatClassToastLabel,
  formatCombinedNisNisn,
  hasAnyGradeScore,
  mergeMissingTeacherSubjects,
  parseCombinedNisNisn,
  syncSubjectsWithTeachers,
  updateAttendanceRecord,
  upsertAttendanceBatch,
  validateClassPayload,
  validateGradingFormula,
  validateStudentImportRows,
  validateStudentPayload,
} from './calculations';
import type { AttendanceRecord, GradeRecord, GradingFormula, SchoolClass, Student, Teacher, WaliKelasAssignment } from '../types';

const baseFormula: GradingFormula = {
  dailyWeight: 40,
  ptsWeight: 30,
  pasWeight: 30,
  kkm: 75,
  dailyMode: 'entered',
  predicateA: 90,
  predicateB: 80,
  predicateC: 70,
};

test('grading formula validation enforces 100% weight sum and predicate order', () => {
  assert.equal(validateGradingFormula(baseFormula).valid, true);
  assert.equal(
    validateGradingFormula({ ...baseFormula, pasWeight: 20 }).valid,
    false
  );
  assert.equal(
    validateGradingFormula({ ...baseFormula, predicateB: 95 }).valid,
    false
  );
});

test('dynamic grading formula computes final score, predicate, and KKM pass status', () => {
  const scores = { nh1: 80, nh2: 90, nh3: null, nh4: null, pts: 84, pas: 88 };
  const result = computeFinalScoreAndPredicate(scores, baseFormula);
  // dailyAvg = 85; weighted = 85*0.4 + 84*0.3 + 88*0.3 = 34 + 25.2 + 26.4 = 85.6
  assert.equal(result.dailyAvg, 85);
  assert.equal(result.finalScore, 85.6);
  assert.equal(result.predicate, 'B');
  assert.equal(result.passed, true);

  // Changing formula dynamically shifts score
  const heavyPas: GradingFormula = { ...baseFormula, dailyWeight: 20, ptsWeight: 20, pasWeight: 60 };
  const shifted = computeFinalScoreAndPredicate(scores, heavyPas);
  // 85*0.2 + 84*0.2 + 88*0.6 = 17 + 16.8 + 52.8 = 86.6
  assert.equal(shifted.finalScore, 86.6);
});

test('attendance batch upsert prevents duplicate records for same student and date', () => {
  const initial = upsertAttendanceBatch([], [
    {
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-12',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
  ]);
  const updated = upsertAttendanceBatch(initial, [
    {
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-12',
      status: 'S',
      note: 'Demam',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
  ]);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].status, 'S');
  assert.equal(updated[0].note, 'Demam');

  const stats = computeAttendanceStats(updated);
  assert.equal(stats.S, 1);
  assert.equal(stats.presentRate, 0);
});

test('student validation allows empty NIS and NISN without failing', () => {
  const res = validateStudentPayload({
    fullName: 'Budi Santoso',
    nis: '',
    nisn: '',
    gender: 'L',
    status: 'Aktif',
  });
  assert.equal(res.valid, true);
  assert.equal(res.errors.length, 0);
});

test('assignHomeroomTeacher ensures only one active homeroom teacher per class period', () => {
  const classes: SchoolClass[] = [
    {
      id: 'CLS-1',
      gradeLevel: 'X',
      major: 'IPA',
      name: 'X IPA 1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: 'GUR-1',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const history: WaliKelasAssignment[] = [
    {
      id: 'WK-1',
      classId: 'CLS-1',
      teacherId: 'GUR-1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      isActive: true,
      assignedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const next = assignHomeroomTeacher(classes, history, {
    classId: 'CLS-1',
    teacherId: 'GUR-2',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });
  const activeForClass = next.history.filter((h) => h.classId === 'CLS-1' && h.isActive);
  assert.equal(activeForClass.length, 1);
  assert.equal(activeForClass[0].teacherId, 'GUR-2');
  assert.equal(next.classes[0].homeroomTeacherId, 'GUR-2');
});

test('student import validation detects duplicates and accepts optional NIS/NISN', () => {
  const classes: SchoolClass[] = [
    {
      id: 'CLS-1',
      gradeLevel: 'X',
      major: 'Merdeka',
      name: 'X-1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: 'GUR-1',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const existing: Student[] = [
    {
      id: 'SIS-1',
      nis: '1001',
      nisn: '009911',
      fullName: 'Siti Aminah',
      gender: 'P',
      birthPlace: 'Bandung',
      birthDate: '2010-01-01',
      address: 'Jl. Merdeka',
      parentName: 'Ahmad',
      parentPhone: '08123',
      parentEmail: '',
      classId: 'CLS-1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];

  const report = validateStudentImportRows(
    [
      { 'Nama Siswa': 'Siti Aminah', 'NIS/NISN': '1001', Kelas: 'X-1' },
      { 'NIS/NISN': '', 'Nama Siswa': 'Andi Wijaya', 'Jenis Kelamin': 'L', Kelas: 'X-1' },
      { 'NIS/NISN': '241099 / 0099887766', 'Nama Siswa': 'Dewi Lestari', 'Jenis Kelamin': 'P', Kelas: 'X-1' },
      { 'Nama Siswa': '', Kelas: 'X-1' },
    ],
    existing,
    classes
  );

  assert.equal(report.validRows.length, 2);
  assert.equal(report.validRows[0].fullName, 'Andi Wijaya');
  assert.equal(report.validRows[1].fullName, 'Dewi Lestari');
  assert.equal(report.validRows[1].nis, '241099');
  assert.equal(report.validRows[1].nisn, '0099887766');
  assert.equal(report.duplicateCount, 1);
  assert.equal(report.errors.length, 2);

  const tplKeys = Object.keys(buildStudentTemplateRow('X.1'));
  assert.deepEqual(tplKeys.slice(0, 4), ['NIS/NISN', 'Nama Siswa', 'Jenis Kelamin', 'Kelas']);

  const exportKeys = Object.keys(buildStudentExportRow(existing[0], 'X-1'));
  assert.deepEqual(exportKeys.slice(0, 4), ['NIS/NISN', 'Nama Siswa', 'Jenis Kelamin', 'Kelas']);
});

test('formatCombinedNisNisn and parseCombinedNisNisn merge and split cleanly', () => {
  assert.equal(formatCombinedNisNisn('241001', '0081234501'), '241001 / 0081234501');
  assert.equal(formatCombinedNisNisn('241001', ''), '241001');
  assert.equal(formatCombinedNisNisn('', '0081234501'), '0081234501');
  assert.equal(formatCombinedNisNisn('', ''), '');

  assert.deepEqual(parseCombinedNisNisn('241001 / 0081234501'), { nis: '241001', nisn: '0081234501' });
  assert.deepEqual(parseCombinedNisNisn('241001'), { nis: '241001', nisn: '' });
  assert.deepEqual(parseCombinedNisNisn('/ 0081234501'), { nis: '', nisn: '0081234501' });
  assert.deepEqual(parseCombinedNisNisn('  '), { nis: '', nisn: '' });
});

test('grade summary stats and edit conflict detection work accurately', () => {
  const stats = computeGradeStats([
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 80,
      nh2: 80,
      nh3: null,
      nh4: null,
      pts: 80,
      pas: 80,
      finalScore: 80,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'G2',
      studentId: 'S2',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 60,
      nh2: 60,
      nh3: null,
      nh4: null,
      pts: 60,
      pas: 60,
      finalScore: 60,
      predicate: 'D',
      passed: false,
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ]);

  assert.equal(stats.average, 70);
  assert.equal(stats.highest, 80);
  assert.equal(stats.lowest, 60);
  assert.equal(stats.passRate, 50);

  assert.equal(detectEditConflict(1, '2026-12-01T00:00:00Z', 2, '2026-12-02T00:00:00Z'), true);
  assert.equal(detectEditConflict(2, '2026-12-02T00:00:00Z', 2, '2026-12-02T00:00:00Z'), false);
});

test('class payload validation requires class name and formats toast labels cleanly', () => {
  assert.equal(validateClassPayload({ gradeLevel: 'X', name: '   ' }).valid, false);
  const ok = validateClassPayload({ gradeLevel: 'X', name: '  Kelas X. 1  ' });
  assert.equal(ok.valid, true);
  assert.equal(ok.normalizedName, 'Kelas X. 1');

  assert.equal(formatClassToastLabel('Kelas X. 1'), 'Kelas X. 1');
  assert.equal(formatClassToastLabel('kelas X. 1'), 'kelas X. 1');
  assert.equal(formatClassToastLabel('X.1'), 'Kelas X.1');
});

test('computeDashboardSummary clears all chart and recap stats immediately when students or grades are empty', () => {
  const sampleStudent: Student = {
    id: 'SIS-1',
    nis: '1001',
    nisn: '',
    fullName: 'Raka Pratama',
    gender: 'L',
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId: 'CLS-1',
    entryYear: '2026',
    status: 'Aktif',
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '2026-12-12T00:00:00Z',
  };
  const sampleAttendance: AttendanceRecord[] = [
    {
      id: 'SIS-1_2026-12-12',
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-12',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      version: 1,
      updatedAt: '2026-12-12T00:00:00Z',
    },
  ];
  const sampleGrades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'SIS-1',
      classId: 'CLS-1',
      subject: 'Matematika',
      teacherId: 'GUR-1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 90,
      nh2: 90,
      nh3: null,
      nh4: null,
      pts: 90,
      pas: 90,
      finalScore: 90,
      predicate: 'A',
      passed: true,
      version: 1,
      updatedAt: '2026-12-12T00:00:00Z',
    },
  ];

  // With populated student & grade data
  const populated = computeDashboardSummary({
    students: [sampleStudent],
    attendance: sampleAttendance,
    grades: sampleGrades,
    today: '2026-12-12',
  });
  assert.equal(populated.activeStudents.length, 1);
  assert.equal(populated.todayStats.presentRate, 100);
  assert.equal(populated.attendanceTrend.length, 1);
  assert.equal(populated.subjectAverages.length, 1);
  assert.equal(populated.gradeStats.average, 90);

  // When all students are empty (even if orphaned attendance/grade records linger)
  const emptyStudents = computeDashboardSummary({
    students: [],
    attendance: sampleAttendance,
    grades: sampleGrades,
    today: '2026-12-12',
  });
  assert.equal(emptyStudents.activeStudents.length, 0);
  assert.equal(emptyStudents.todayStats.total, 0);
  assert.equal(emptyStudents.todayStats.presentRate, 0);
  assert.equal(emptyStudents.overallStats.total, 0);
  assert.equal(emptyStudents.overallStats.presentRate, 0);
  assert.deepEqual(emptyStudents.attendanceTrend, []);
  assert.equal(emptyStudents.gradeStats.average, 0);
  assert.equal(emptyStudents.gradeStats.passRate, 0);
  assert.deepEqual(emptyStudents.subjectAverages, []);

  // When grades are cleared or contain only null components
  const blankGrade: GradeRecord = {
    ...sampleGrades[0],
    nh1: null,
    nh2: null,
    nh3: null,
    nh4: null,
    pts: null,
    pas: null,
    finalScore: 0,
  };
  assert.equal(hasAnyGradeScore(blankGrade), false);
  const emptyGrades = computeDashboardSummary({
    students: [sampleStudent],
    attendance: sampleAttendance,
    grades: [blankGrade],
    today: '2026-12-12',
  });
  assert.equal(emptyGrades.gradeStats.count, 0);
  assert.equal(emptyGrades.gradeStats.average, 0);
  assert.deepEqual(emptyGrades.subjectAverages, []);
});

test('syncSubjectsWithTeachers clears stale initial subjects when all teachers are deleted and follows new teachers', () => {
  const mkTeacher = (id: string, subject: string): Pick<Teacher, 'id' | 'subject'> => ({ id, subject });
  const initialSubjects = ['Matematika', 'Bahasa Indonesia', 'Fisika', 'Kimia', 'Biologi'];
  const initialTeachers = [
    mkTeacher('G1', 'Matematika'),
    mkTeacher('G2', 'Bahasa Indonesia'),
    mkTeacher('G3', 'Fisika'),
  ];

  // 1. Delete all teachers -> subjects become completely empty (no stale initial subjects)
  const afterClear = syncSubjectsWithTeachers({
    currentSubjects: initialSubjects,
    prevTeachers: initialTeachers,
    nextTeachers: [],
  });
  assert.deepEqual(afterClear, []);

  // 2. Add new teacher roster -> subjects reflect ONLY the new teachers
  const newTeacher1 = [mkTeacher('G10', 'PJOK')];
  const afterAdd1 = syncSubjectsWithTeachers({
    currentSubjects: initialSubjects, // even if stale array was still present
    prevTeachers: [],
    nextTeachers: newTeacher1,
  });
  assert.deepEqual(afterAdd1, ['PJOK']);

  // 3. Add a second teacher -> appended cleanly without duplicates
  const newTeachers2 = [mkTeacher('G10', 'PJOK'), mkTeacher('G11', 'Seni Budaya'), mkTeacher('G12', 'pjok')];
  const afterAdd2 = syncSubjectsWithTeachers({
    currentSubjects: afterAdd1,
    prevTeachers: newTeacher1,
    nextTeachers: newTeachers2,
  });
  assert.deepEqual(afterAdd2, ['PJOK', 'Seni Budaya']);

  // 4. Edit teacher's subject -> replaces orphaned subject with updated one
  const editedTeachers = [mkTeacher('G10', 'PJOK'), mkTeacher('G11', 'Prakarya')];
  const afterEdit = syncSubjectsWithTeachers({
    currentSubjects: afterAdd2,
    prevTeachers: newTeachers2,
    nextTeachers: editedTeachers,
  });
  assert.deepEqual(afterEdit, ['PJOK', 'Prakarya']);

  // 5. Delete single teacher -> removes their subject if no other teacher teaches it
  const afterDeleteOne = syncSubjectsWithTeachers({
    currentSubjects: afterEdit,
    prevTeachers: editedTeachers,
    nextTeachers: [mkTeacher('G10', 'PJOK')],
  });
  assert.deepEqual(afterDeleteOne, ['PJOK']);

  // 6. Merge missing subjects preserves order and deduplicates case-insensitively
  assert.deepEqual(
    mergeMissingTeacherSubjects(['PJOK'], [mkTeacher('G1', 'pjok'), mkTeacher('G2', 'Bahasa Arab')]),
    ['PJOK', 'Bahasa Arab']
  );
});

test('computeStudentsPerClassChart aggregates active students and gender breakdown per class', () => {
  const classes: SchoolClass[] = [
    {
      id: 'CLS-11',
      gradeLevel: 'XI',
      major: '',
      name: 'XI.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
    {
      id: 'CLS-10',
      gradeLevel: 'X',
      major: '',
      name: 'X.1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const mkStu = (id: string, classId: string, gender: 'L' | 'P', status: Student['status'] = 'Aktif'): Student => ({
    id,
    nis: '',
    nisn: '',
    fullName: `Siswa ${id}`,
    gender,
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId,
    entryYear: '2026',
    status,
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '2026-07-01T00:00:00Z',
  });
  const students = [
    mkStu('S1', 'CLS-10', 'L'),
    mkStu('S2', 'CLS-10', 'P'),
    mkStu('S3', 'CLS-10', 'P', 'Pindah'),
    mkStu('S4', 'CLS-11', 'L'),
  ];

  const chart = computeStudentsPerClassChart(students, classes);
  assert.equal(chart.length, 2);
  assert.equal(chart[0].classId, 'CLS-10');
  assert.equal(chart[0].activeCount, 2);
  assert.equal(chart[0].totalCount, 3);
  assert.equal(chart[0].maleCount, 1);
  assert.equal(chart[0].femaleCount, 1);
  assert.equal(chart[1].classId, 'CLS-11');
  assert.equal(chart[1].activeCount, 1);
});

test('computeAttendanceChartByPeriod supports daily, weekly, monthly, and semester views', () => {
  const students: Student[] = [
    {
      id: 'S1',
      nis: '',
      nisn: '',
      fullName: 'Budi',
      gender: 'L',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const mkAtt = (date: string, status: AttendanceRecord['status'], semester: AttendanceRecord['semester']): AttendanceRecord => ({
    id: `S1_${date}`,
    studentId: 'S1',
    classId: 'C1',
    date,
    status,
    note: '',
    recordedBy: 'Admin',
    academicYear: '2026/2027',
    semester,
    version: 1,
    updatedAt: '2026-12-01T00:00:00Z',
  });

  const records = [
    mkAtt('2026-10-05', 'H', 'Ganjil'),
    mkAtt('2026-10-06', 'A', 'Ganjil'),
    mkAtt('2026-11-16', 'H', 'Ganjil'),
    mkAtt('2027-01-12', 'H', 'Genap'),
  ];

  const daily = computeAttendanceChartByPeriod({ attendance: records, students, period: 'daily' });
  assert.equal(daily.length, 4);
  assert.equal(daily[0].presentRate, 100);
  assert.equal(daily[1].presentRate, 0);

  const weekly = computeAttendanceChartByPeriod({ attendance: records, students, period: 'weekly' });
  assert.equal(weekly.length, 3);
  assert.equal(weekly[0].presentRate, 50);

  const monthly = computeAttendanceChartByPeriod({ attendance: records, students, period: 'monthly' });
  assert.equal(monthly.length, 3);
  assert.equal(monthly[0].H, 1);
  assert.equal(monthly[0].A, 1);

  const semester = computeAttendanceChartByPeriod({ attendance: records, students, period: 'semester' });
  assert.equal(semester.length, 2);
  assert.equal(semester[0].key, '2026/2027__Ganjil');
  assert.equal(semester[1].key, '2026/2027__Genap');
});

test('computeGradesAnalytics computes subject, class, component averages, and predicate distribution', () => {
  const classes: SchoolClass[] = [
    {
      id: 'C1',
      gradeLevel: 'X',
      major: 'Merdeka',
      name: 'X-1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const students: Student[] = [
    {
      id: 'S1',
      nis: '',
      nisn: '',
      fullName: 'Siti',
      gender: 'P',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const grades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 90,
      nh2: 90,
      nh3: null,
      nh4: null,
      pts: 92,
      pas: 94,
      finalScore: 92,
      predicate: 'A',
      passed: true,
      version: 1,
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const analytics = computeGradesAnalytics({ grades, students, classes });
  assert.equal(analytics.stats.average, 92);
  assert.equal(analytics.bySubject[0].dailyAvg, 90);
  assert.equal(analytics.bySubject[0].ptsAvg, 92);
  assert.equal(analytics.bySubject[0].pasAvg, 94);
  assert.equal(analytics.byClass[0].className, 'X-1');
  assert.equal(analytics.predicateDistribution.find((p) => p.predicate === 'A')?.count, 1);
  assert.equal(analytics.predicateDistribution.find((p) => p.predicate === 'A')?.percentage, 100);
});

test('computeDashboardAnalytics filters KPI, donuts, and daily/monthly attendance by class, semester, and year', () => {
  const teachers: Teacher[] = [
    {
      id: 'T1',
      nip: '',
      nuptk: '',
      fullName: 'Pak Budi',
      birthPlace: '',
      birthDate: '',
      gender: 'L',
      address: '',
      phone: '',
      email: '',
      lastEducation: 'S1',
      employmentStatus: 'PNS',
      subject: 'Matematika',
      position: 'Guru',
      photoUrl: '',
      username: 'budi',
      isActive: true,
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
  ];
  const classes: SchoolClass[] = [
    {
      id: 'C1',
      gradeLevel: 'X',
      major: 'Merdeka',
      name: 'X-1',
      academicYear: '2026/2027',
      capacity: 36,
      homeroomTeacherId: 'T1',
      version: 1,
      updatedAt: '2026-07-01T00:00:00Z',
    },
    {
      id: 'C2',
      gradeLevel: 'XI',
      major: 'IPA',
      name: 'XI-1',
      academicYear: '2025/2026',
      capacity: 36,
      homeroomTeacherId: '',
      version: 1,
      updatedAt: '2025-07-01T00:00:00Z',
    },
  ];
  const mkStudent = (id: string, classId: string, gender: 'L' | 'P'): Student => ({
    id,
    nis: '',
    nisn: '',
    fullName: `Siswa ${id}`,
    gender,
    birthPlace: '',
    birthDate: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    classId,
    entryYear: '2026',
    status: 'Aktif',
    photoUrl: '',
    academicHistory: [],
    version: 1,
    updatedAt: '2026-07-01T00:00:00Z',
  });
  const students = [mkStudent('S1', 'C1', 'L'), mkStudent('S2', 'C2', 'P')];
  const attendance: AttendanceRecord[] = [
    {
      id: 'S1_2026-10-05',
      studentId: 'S1',
      classId: 'C1',
      date: '2026-10-05',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      version: 1,
      updatedAt: '2026-10-05T00:00:00Z',
    },
    {
      id: 'S2_2026-02-10',
      studentId: 'S2',
      classId: 'C2',
      date: '2026-02-10',
      status: 'A',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2025/2026',
      semester: 'Genap',
      version: 1,
      updatedAt: '2026-02-10T00:00:00Z',
    },
  ];
  const grades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 88,
      nh2: null,
      nh3: null,
      nh4: null,
      pts: 85,
      pas: 90,
      finalScore: 87.7,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '2026-10-10T00:00:00Z',
    },
    {
      id: 'G2',
      studentId: 'S2',
      classId: 'C2',
      subject: 'Fisika',
      teacherId: 'T1',
      academicYear: '2025/2026',
      semester: 'Genap',
      nh1: 60,
      nh2: null,
      nh3: null,
      nh4: null,
      pts: 62,
      pas: 64,
      finalScore: 61.8,
      predicate: 'D',
      passed: false,
      version: 1,
      updatedAt: '2026-02-20T00:00:00Z',
    },
  ];

  const all = computeDashboardAnalytics({
    teachers,
    classes,
    students,
    attendance,
    grades,
    activeYear: '2026/2027',
    filters: { classId: 'ALL', semester: 'ALL', academicYear: 'ALL' },
    today: '2026-10-05',
  });
  assert.equal(all.teacherCount, 1);
  assert.equal(all.studentCount, 2);
  assert.equal(all.classCount, 2);
  assert.equal(all.attendanceStats.total, 2);
  assert.equal(all.attendanceStats.presentRate, 50);
  assert.equal(all.gradePassedCount, 1);
  assert.equal(all.gradeFailedCount, 1);
  assert.equal(all.dailyAttendance.length, 2);
  assert.equal(all.monthlyAttendance.length, 2);

  const filteredGanjilC1 = computeDashboardAnalytics({
    teachers,
    classes,
    students,
    attendance,
    grades,
    activeYear: '2026/2027',
    filters: { classId: 'C1', semester: 'Ganjil', academicYear: '2026/2027' },
    today: '2026-10-05',
  });
  assert.equal(filteredGanjilC1.studentCount, 1);
  assert.equal(filteredGanjilC1.classCount, 1);
  assert.equal(filteredGanjilC1.attendanceStats.H, 1);
  assert.equal(filteredGanjilC1.attendanceStats.presentRate, 100);
  assert.equal(filteredGanjilC1.gradePassedCount, 1);
  assert.equal(filteredGanjilC1.gradeFailedCount, 0);
  assert.equal(filteredGanjilC1.dailyAttendance.length, 1);
  assert.equal(filteredGanjilC1.monthlyAttendance.length, 1);
});

test('attendance edit and delete helpers update records cleanly without duplicates', () => {
  const initial = upsertAttendanceBatch([], [
    {
      studentId: 'SIS-1',
      classId: 'CLS-1',
      date: '2026-12-10',
      status: 'H',
      note: '',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
    {
      studentId: 'SIS-2',
      classId: 'CLS-1',
      date: '2026-12-10',
      status: 'A',
      note: 'Tanpa keterangan',
      recordedBy: 'Admin',
      academicYear: '2026/2027',
      semester: 'Ganjil',
    },
  ]);

  const edited = updateAttendanceRecord(initial, {
    id: 'SIS-2_2026-12-10',
    date: '2026-12-11',
    status: 'I',
    note: 'Izin keluarga',
    recordedBy: 'Admin',
  });
  assert.equal(edited.length, 2);
  const moved = edited.find((r) => r.studentId === 'SIS-2');
  assert.equal(moved?.id, 'SIS-2_2026-12-11');
  assert.equal(moved?.status, 'I');
  assert.equal(moved?.note, 'Izin keluarga');
  assert.equal(moved?.version, 2);

  const afterSingleDelete = deleteAttendanceRecords(edited, ['SIS-1_2026-12-10']);
  assert.equal(afterSingleDelete.length, 1);
  assert.equal(afterSingleDelete[0]?.studentId, 'SIS-2');

  const afterDateDelete = deleteAttendanceByClassAndDate(afterSingleDelete, 'CLS-1', '2026-12-11');
  assert.equal(afterDateDelete.length, 0);
});

test('computeDailyAverage uses 3 daily grade columns (NH1-NH3) in entered and all3 modes', () => {
  assert.equal(computeDailyAverage({ nh1: 90, nh2: 75, nh3: null }, 'entered'), 82.5);
  assert.equal(computeDailyAverage({ nh1: 90, nh2: 75, nh3: null }, 'all3'), 55);
});

test('buildOverallGradeReportRows computes H1-H3, PTS, PAS, finalScore, tied competition ranking, predicate, and remark', () => {
  const sampleStudents: Student[] = [
    {
      id: 'S1',
      nis: '101',
      nisn: '',
      fullName: 'Andi',
      gender: 'L',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
    {
      id: 'S2',
      nis: '102',
      nisn: '',
      fullName: 'Bima',
      gender: 'L',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
    {
      id: 'S3',
      nis: '103',
      nisn: '',
      fullName: 'Citra',
      gender: 'P',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
    {
      id: 'S4',
      nis: '104',
      nisn: '',
      fullName: 'Dina',
      gender: 'P',
      birthPlace: '',
      birthDate: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      classId: 'C1',
      entryYear: '2026',
      status: 'Aktif',
      photoUrl: '',
      academicHistory: [],
      version: 1,
      updatedAt: '',
    },
  ];
  const sampleGrades: GradeRecord[] = [
    {
      id: 'G1',
      studentId: 'S1',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 80,
      nh2: 80,
      nh3: 80,
      pts: 80,
      pas: 80,
      finalScore: 80,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '',
    },
    {
      id: 'G2',
      studentId: 'S2',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 90,
      nh2: 92,
      nh3: 94,
      pts: 90,
      pas: 92,
      finalScore: 91.4,
      predicate: 'A',
      passed: true,
      version: 1,
      updatedAt: '',
    },
    {
      id: 'G3',
      studentId: 'S3',
      classId: 'C1',
      subject: 'Matematika',
      teacherId: 'T1',
      academicYear: '2026/2027',
      semester: 'Ganjil',
      nh1: 80,
      nh2: 80,
      nh3: 80,
      pts: 80,
      pas: 80,
      finalScore: 80,
      predicate: 'B',
      passed: true,
      version: 1,
      updatedAt: '',
    },
  ];

  const rows = buildOverallGradeReportRows({
    students: sampleStudents,
    grades: sampleGrades,
    subject: 'Matematika',
    academicYear: '2026/2027',
    semester: 'Ganjil',
  });

  assert.equal(rows.length, 4);
  assert.deepEqual(
    rows.map((r) => ({ name: r.studentName, rank: r.ranking, finalScore: r.finalScore, pred: r.predicate })),
    [
      { name: 'Bima', rank: 1, finalScore: 91.4, pred: 'A' },
      { name: 'Andi', rank: 2, finalScore: 80, pred: 'B' },
      { name: 'Citra', rank: 3, finalScore: 80, pred: 'B' },
      { name: 'Dina', rank: '-', finalScore: '-', pred: '-' },
    ]
  );
  const numericRanks = rows.map((r) => r.ranking).filter((r): r is number => typeof r === 'number');
  assert.equal(new Set(numericRanks).size, numericRanks.length);
  assert.equal(rows[0]?.h1, 90);
  assert.equal(rows[0]?.h2, 92);
  assert.equal(rows[0]?.h3, 94);
  assert.equal(rows[0]?.pts, 90);
  assert.equal(rows[0]?.pas, 92);
  assert.equal(rows[0]?.remark, 'Tuntas');
  assert.equal(rows[3]?.remark, '-');
});


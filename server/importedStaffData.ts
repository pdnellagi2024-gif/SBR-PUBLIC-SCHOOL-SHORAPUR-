export interface ImportedPdfStaffRow {
  srNo: number;
  department: 'Primary School' | 'High School';
  fullName: string;
  designation: string;
  rawDesignation: string;
}

/**
 * Exact verbatim 24 teaching staff entries extracted from the uploaded
 * 1-page PDF ("1 TO 10 STUDETNS LIST AND SATFF LIST.pdf"):
 *   - PRIMARY TEACHER'S LIST 2026-27: 17 teachers (note Sl.No 16 appears twice in the source sheet)
 *   - HIGH SCHOOL TEACHER'S LIST 2026-27: 7 teachers
 * Missing fields (contact number, address, date of joining, qualification, email, subject)
 * are intentionally left blank during import and never invented.
 */
export const UPLOADED_PDF_STAFF: ImportedPdfStaffRow[] = [
  // PRIMARY TEACHER'S LIST 2026-27 (17 rows)
  { srNo: 1, department: 'Primary School', fullName: 'Sri Banshankarayya N H', designation: 'Headmaster', rawDesignation: 'Head Master' },
  { srNo: 2, department: 'Primary School', fullName: 'Smt Ratnamma', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 3, department: 'Primary School', fullName: 'Smt. Bhagyashree', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 4, department: 'Primary School', fullName: 'Shri. Siddappa', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 5, department: 'Primary School', fullName: 'Smt. Leela Sharma', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 6, department: 'Primary School', fullName: 'Sri Malkayya swami', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 7, department: 'Primary School', fullName: 'Shri. Prabhuling.R', designation: 'Drawing Teacher', rawDesignation: 'Drawing Teacher' },
  { srNo: 8, department: 'Primary School', fullName: 'Sri Gollalappa', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 9, department: 'Primary School', fullName: 'Smt Chaya Bhople', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 10, department: 'Primary School', fullName: 'Miss laxmi', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 11, department: 'Primary School', fullName: 'Smt Jyoti', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 12, department: 'Primary School', fullName: 'Miss Vishwapoorva', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 13, department: 'Primary School', fullName: 'Sri Siddaraj', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 14, department: 'Primary School', fullName: 'Smt Shailaja', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 15, department: 'Primary School', fullName: 'Sri Mounesh', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 16, department: 'Primary School', fullName: 'Sri Mounesh (New)', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 17, department: 'Primary School', fullName: 'Miss Jagadevi', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },

  // HIGH SCHOOL TEACHER'S LIST 2026-27 (7 rows)
  { srNo: 1, department: 'High School', fullName: 'Sri Revappa Patil', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 2, department: 'High School', fullName: 'Sri Basavaraj Davalagi', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 3, department: 'High School', fullName: 'Smt Poornima', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 4, department: 'High School', fullName: 'Sri Suguresh', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 5, department: 'High School', fullName: 'Sri Santoshkumar', designation: 'Physical Education Teacher', rawDesignation: 'Physical Teacher' },
  { srNo: 6, department: 'High School', fullName: 'Sri Appasab H', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
  { srNo: 7, department: 'High School', fullName: 'Sri Prakash', designation: 'Assistant Teacher', rawDesignation: 'Ass. Teacher' },
];

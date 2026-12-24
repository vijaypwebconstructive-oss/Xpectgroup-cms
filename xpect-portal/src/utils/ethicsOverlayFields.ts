import type { OverlayField } from "./contractLayout";

// Employee Declaration is on page 10 of the updated EmployeeEthics.pdf.
// Coordinates: see utils/contractLayout.ts.
export const ethicsOverlayFields: OverlayField[] = [
  {
    id: "employeeName",
    page: 10,
    x: 467,
    y: 508,
    width: 260,
    height: 30,
  },

  {
    id: "employeeSignature",
    page: 10,
    x: 491,
    // Top of the signature box (same spot the PDF always used)
    y: 405,
    width: 120,
    height: 50,
  },

  {
    id: "employeeDate",
    page: 10,
    x: 459,
    y: 538,
    width: 120,
    height: 30,
  },

  {
    id: "designation",
    page: 10,
    x: 191,
    y: 538,
    width: 260,
    height: 30,
  },

  {
    id: "Ownername",
    page: 10,
    x: 153,
    y: 508,
    width: 260,
    height: 30,
  },

  {
    id: "ownerDate",
    page: 10,
    x: 145,
    y: 568,
    width: 260,
    height: 30,
  },

  // Employee signature in the bottom-right corner of every page
  {
    id: "employeeSignature",
    pages: "all",
    x: 735,
    y: 1147,
    width: 90,
    height: 35,
  },
];

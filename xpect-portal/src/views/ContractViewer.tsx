import { Document, Page, pdfjs } from "react-pdf";
import { useState, useRef, useEffect, forwardRef } from "react";
import {
  PREVIEW_WIDTH,
  isFieldOnPage,
  layoutField,
  type OverlayField,
} from "../utils/contractLayout";
import { buildContractData } from "../utils/contractData";

import "react-pdf/dist/Page/TextLayer.css";
import "react-pdf/dist/Page/AnnotationLayer.css";

pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;

interface Props {
  pdfUrl: string;
  invitation: any;
  personalDetails: any;
  employeeSignature: string | null;
  overlayFields: OverlayField[];
}

const ContractViewer = forwardRef<HTMLDivElement, Props>(
  (
    { pdfUrl, invitation, personalDetails, employeeSignature, overlayFields },
    ref,
  ) => {
    const [numPages, setNumPages] = useState(0);

    const containerRef = useRef<HTMLDivElement>(null);

    const [pdfWidth, setPdfWidth] = useState(850);

    /*
     * ---------------------------------------------
     * RESPONSIVE PDF WIDTH
     * ---------------------------------------------
     */

    useEffect(() => {
      const updateWidth = () => {
        if (!containerRef.current) return;

        const width = containerRef.current.clientWidth;

        setPdfWidth(Math.min(width, 850));
      };

      updateWidth();

      window.addEventListener("resize", updateWidth);

      return () => {
        window.removeEventListener("resize", updateWidth);
      };
    }, []);

    // Same values and layout as the generated PDF
    const overlayData: Record<string, any> = buildContractData({
      personalDetails,
      invitation,
      employeeSignature,
    });

    // Real page sizes in PDF points (A4 until a page reports its size)
    const [pageSizes, setPageSizes] = useState<
      Record<number, { width: number; height: number }>
    >({});
    const getPageSize = (pageNumber: number) =>
      pageSizes[pageNumber] ?? { width: 595.28, height: 841.89 };

    /*
     * ---------------------------------------------
     * RENDER
     * ---------------------------------------------
     */

    return (
      <div
        id="contract-viewer"
        className="border  overflow-hidden bg-gray-100"
        ref={(node) => {
          containerRef.current = node;

          if (typeof ref === "function") {
            ref(node);
          } else if (ref) {
            ref.current = node;
          }
        }}
      >
        <Document
          file={pdfUrl}
          onLoadSuccess={({ numPages }) => {
            setNumPages(numPages);
          }}
          onLoadError={(error) => {
            console.error("PDF Error:", error);
          }}
        >
          {Array.from(new Array(numPages), (_, index) => {
            const pageNumber = index + 1;

            /*
             * Only fields belonging to this page
             */

            const pageFields = overlayFields.filter((field) =>
              isFieldOnPage(field, pageNumber),
            );
            const pageSize = getPageSize(pageNumber);

            return (
              <div
                key={pageNumber}
                className="pdf-page relative mb-8"
                style={{
                  width: pdfWidth,
                }}
              >
                {/* ---------------------------------
                      PDF PAGE
                     --------------------------------- */}

                <Page
                  pageNumber={pageNumber}
                  width={pdfWidth}
                  onLoadSuccess={(page) => {
                    const [, , width, height] = page.view;
                    if (pageSizes[pageNumber]?.width !== width) {
                      setPageSizes((prev) => ({
                        ...prev,
                        [pageNumber]: { width, height },
                      }));
                    }
                  }}
                />

                {/* ---------------------------------
                      OVERLAYS (same layout as the PDF)
                     --------------------------------- */}

                <svg
                  className="absolute left-0 top-0"
                  width={pdfWidth}
                  height={(pdfWidth * pageSize.height) / pageSize.width}
                  viewBox={`0 0 ${PREVIEW_WIDTH} ${(PREVIEW_WIDTH * pageSize.height) / pageSize.width}`}
                  style={{ pointerEvents: "none", zIndex: 10 }}
                >
                  {pageFields.flatMap((field, fieldIndex) =>
                    layoutField(field, overlayData[field.id], pageSize.width).map(
                      (item, itemIndex) =>
                        item.kind === "text" ? (
                          <text
                            key={`${fieldIndex}-${itemIndex}`}
                            x={item.x}
                            y={item.baseline}
                            fontSize={item.fontSize}
                            fontFamily="Helvetica, Arial, sans-serif"
                            fill="#000"
                          >
                            {item.text}
                          </text>
                        ) : (
                          <image
                            key={`${fieldIndex}-${itemIndex}`}
                            href={item.src}
                            x={item.x}
                            y={item.y}
                            width={item.width}
                            height={item.height}
                            preserveAspectRatio="xMidYMid meet"
                          />
                        ),
                    ),
                  )}
                </svg>
              </div>
            );
          })}
        </Document>
      </div>
    );
  },
);

ContractViewer.displayName = "ContractViewer";

export default ContractViewer;

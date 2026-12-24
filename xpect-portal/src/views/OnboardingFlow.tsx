import React, { useState, useEffect } from "react";
import { useCleaners } from "../context/CleanersContext";
import {
  Cleaner,
  EmploymentType,
  VerificationStatus,
  DBSStatus,
  Document,
  DocumentStatus,
  AppView,
} from "../types";
import api from "../services/api";
import { clearEmployeeSession } from "../utils/auth";
import EmploymentContractStep from "./EmploymentContractStep";
import { generateContract } from "./generateContract";
import {
  overlayFields as contractOverlayFields,
  CONTRACT_PDF_URL,
} from "../utils/overlayFields";
import { buildContractData } from "../utils/contractData";
import { ethicsOverlayFields } from "../utils/ethicsOverlayFields";
import LinkExpiredPopup from "../components/LinkExpiredPopup";
import { compressImage, readAsDataUrl } from "../utils/imageCompression";

// Largest file the server accepts for one onboarding document
const MAX_UPLOAD_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_UPLOAD_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

// National Insurance number: stored as "QQ123456C" (no spaces, uppercase)
const normalizeNiNumber = (value: string) =>
  value
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 9);

// Display as "QQ 12 34 56 C"
const formatNiNumber = (value: string) => {
  const n = normalizeNiNumber(value);
  return [
    n.slice(0, 2),
    n.slice(2, 4),
    n.slice(4, 6),
    n.slice(6, 8),
    n.slice(8),
  ]
    .filter(Boolean)
    .join(" ");
};

// HMRC format: 2 prefix letters (with excluded letters/prefixes),
// 6 digits and a suffix letter A–D
const isValidNiNumber = (value: string) =>
  /^(?!BG|GB|KN|NK|NT|TN|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\d{6}[A-D]$/.test(
    normalizeNiNumber(value),
  );

// Format a UK sort code as "12-34-56" (digits only, max 6)
const formatSortCode = (value: string) =>
  value
    .replace(/\D/g, "")
    .slice(0, 6)
    .replace(/(\d{2})(?=\d)/g, "$1-");

// Validate UK bank details; returns field → error message
const getBankDetailsErrors = (bank: {
  accountHolderName: string;
  bankName: string;
  sortCode: string;
  accountNumber: string;
  rollNumber: string;
}): Record<string, string> => {
  const errors: Record<string, string> = {};

  if (!bank.accountHolderName.trim()) {
    errors.accountHolderName = "Account holder name is required";
  } else if (
    !/^[A-Za-z][A-Za-z\s.'-]{1,69}$/.test(bank.accountHolderName.trim())
  ) {
    errors.accountHolderName =
      "Use letters only (spaces, hyphens and apostrophes are allowed)";
  }

  if (!bank.bankName.trim()) {
    errors.bankName = "Bank or building society name is required";
  }

  if (!bank.sortCode.trim()) {
    errors.sortCode = "Sort code is required";
  } else if (!/^\d{2}-\d{2}-\d{2}$/.test(formatSortCode(bank.sortCode))) {
    errors.sortCode = "Sort code must be 6 digits (e.g. 12-34-56)";
  }

  if (!bank.accountNumber.trim()) {
    errors.accountNumber = "Account number is required";
  } else if (!/^\d{8}$/.test(bank.accountNumber.trim())) {
    errors.accountNumber = "Account number must be 8 digits";
  }

  if (
    bank.rollNumber.trim() &&
    !/^[A-Za-z0-9./ -]{1,18}$/.test(bank.rollNumber.trim())
  ) {
    errors.rollNumber = "Roll number can be up to 18 letters or numbers";
  }

  return errors;
};

interface OnboardingFlowProps {
  onComplete: () => void;
  onCancel: () => void;
  onNavigate: (view: AppView) => void;
}

const onboardingVideos: Record<
  number,
  { title: string; description: string; videoUrl: string; thumbnail: string }
> = {
  1: {
    title: "Citizenship / Immigration Status",
    description: "Learn how to select your citizenship status.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_1",
    thumbnail: "/videos/thumbnails/step-1.jpg",
  },
  2: {
    title: "Personal Details",
    description:
      "Learn how to complete your personal details, login, National Insurance and bank details.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_2",
    thumbnail: "/videos/thumbnails/step-2.jpg",
  },
  3: {
    title: "Right to Work",
    description: "Learn how to provide your right-to-work details.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_3",
    thumbnail: "/videos/thumbnails/step-3.jpg",
  },
  4: {
    title: "Visa Type",
    description: "Learn how to select your visa type.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_4",
    thumbnail: "/videos/thumbnails/step-4.jpg",
  },
  5: {
    title: "Student Visa Details",
    description: "Learn how to enter your student visa details.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_5",
    thumbnail: "/videos/thumbnails/step-5.jpg",
  },
  6: {
    title: "Identity Proof",
    description: "Learn how to upload your identity documents.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_6",
    thumbnail: "/videos/thumbnails/step-6.jpg",
  },
  7: {
    title: "Employment Type",
    description: "Learn how to choose your employment type.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_7",
    thumbnail: "/videos/thumbnails/step-7.jpg",
  },
  8: {
    title: "DBS Check",
    description: "Learn how to complete the DBS section.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_8",
    thumbnail: "/videos/thumbnails/step-8.jpg",
  },
  9: {
    title: "Employment Preferences",
    description: "Learn how to choose your availability and shift pattern.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_9",
    thumbnail: "/videos/thumbnails/step-9.jpg",
  },
  10: {
    title: "Employment Documents",
    description:
      "Learn how to read and sign your employment contract and ethics agreement.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_10",
    thumbnail: "/videos/thumbnails/step-10.jpg",
  },
  11: {
    title: "Declarations",
    description: "Learn how to review and accept the final declarations.",
    videoUrl: "https://www.youtube.com/embed/VIDEO_ID_11",
    thumbnail: "/videos/thumbnails/step-11.jpg",
  },
};

// General guide used for any step whose video ID has not been added yet
const DEFAULT_GUIDE_VIDEO_URL = "https://www.youtube.com/embed/zH4s1H2pHyM";
const DEFAULT_GUIDE_THUMBNAIL = "/thumnail.png";

// Video + thumbnail for the current step. A step still using a "VIDEO_ID_x"
// placeholder falls back to the general guide video.
const getStepVideo = (step: number) => {
  const config = onboardingVideos[step];
  const hasOwnVideo = !!config && !config.videoUrl.includes("VIDEO_ID");
  const videoUrl = hasOwnVideo ? config.videoUrl : DEFAULT_GUIDE_VIDEO_URL;
  const youtubeId = videoUrl.match(/embed\/([^?/]+)/)?.[1];

  return {
    title: config?.title || "Onboarding Guide",
    description:
      config?.description ||
      "Keep your passport and recent documents ready before you continue.",
    videoUrl,
    thumbnail: hasOwnVideo ? config.thumbnail : DEFAULT_GUIDE_THUMBNAIL,
    // Used if the step's thumbnail image does not exist
    fallbackThumbnail:
      hasOwnVideo && youtubeId
        ? `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`
        : DEFAULT_GUIDE_THUMBNAIL,
  };
};

const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  onComplete: _onComplete,
  onCancel,
  onNavigate,
}) => {
  const { addCleaner } = useCleaners();

  // const currentVideo = onboardingVideos[step];

  // ALL HOOKS MUST BE DECLARED FIRST - before any conditional returns
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [isVerified, setIsVerified] = useState(false);
  const [checkingToken, setCheckingToken] = useState(true);
  // Invitation passed its 3-working-day deadline → show the expired popup
  const [linkExpired, setLinkExpired] = useState(false);
  const [invitation, setInvitation] = useState<any>(null);
  const [step, setStep] = useState(1); // Start at step 1 - Citizenship/Immigration Status
  const [showVideoModal, setShowVideoModal] = useState(false);
  // Personal details state
  const [personalDetails, setPersonalDetails] = useState({
    name: "",
    email: "",
    phoneNumber: "",
    dob: "",
    address: "",
    gender: "",
  });

  const [citizenshipStatus, setCitizenshipStatus] = useState<string | null>(
    null,
  );
  const [visaType, setVisaType] = useState<string | null>(null);
  const [visaOther, setVisaOther] = useState("");
  const [accountDetails, setAccountDetails] = useState({
    username: "",
    password: "",
    confirmPassword: "",
  });
  // Passport photo state
  const [passportPhoto, setPassportPhoto] = useState<string | null>(null);
  const [passportPhotoFile, setPassportPhotoFile] = useState<File | null>(null);

  // Right to Work state
  const [shareCode, setShareCode] = useState("");

  // Student Visa specific state
  const [uniName, setUniName] = useState("");
  const [courseName, setCourseName] = useState("");
  const [termStart, setTermStart] = useState("");
  const [termEnd, setTermEnd] = useState("");
  const [hasAgreedToHours, setHasAgreedToHours] = useState(false);

  // Work Preference state
  const [workPreference, setWorkPreference] = useState<
    "Full-Time" | "Part-Time" | null
  >(null);

  // Employment Preferences state (Step 9)
  const [availabilityToStart, setAvailabilityToStart] = useState("");

  // National Insurance number (Step 2). Kept outside personalDetails so older
  // saved progress (without this field) still restores safely.
  const [niNumber, setNiNumber] = useState("");
  const [noNiNumber, setNoNiNumber] = useState(false);

  // UK bank details for salary payments (Step 9)
  const [bankDetails, setBankDetails] = useState({
    accountHolderName: "",
    bankName: "",
    sortCode: "",
    accountNumber: "",
    rollNumber: "", // building society roll number (optional)
  });
  const [preferredShiftPattern, setPreferredShiftPattern] = useState("");

  // Employment type state
  const [employmentType, setEmploymentType] = useState<EmploymentType | null>(
    null,
  );

  // Employment Contract
  const [contractRead, setContractRead] = useState(false);
  const [contractAccepted, setContractAccepted] = useState(false);
  const [contractViewed, setContractViewed] = useState(false);
  const [ethicsRead, setEthicsRead] = useState(false);
  const [ethicsAccepted, setEthicsAccepted] = useState(false);

  const [employeeSignature, setEmployeeSignature] = useState<string | null>(
    null,
  );

  // DBS state
  const [hasDBS, setHasDBS] = useState<boolean | null>(null);
  // Consent required when the applicant has no DBS certificate
  const [dbsConsent, setDbsConsent] = useState(false);

  // Declarations state
  const [declarations, setDeclarations] = useState({
    accuracy: false,
    rtw: false,
    approval: false,
    gdpr: false,
  });

  // Validation errors state
  const [validationErrors, setValidationErrors] = useState<
    Record<string, string>
  >({});

  // Tracks the latest username sent for checking, so a slow older
  // response cannot overwrite the result for what the user typed last.
  const latestUsernameCheckRef = React.useRef("");

  const validateUsername = async (): Promise<boolean> => {
    const username = accountDetails.username.trim();

    if (!username) {
      return false;
    }

    latestUsernameCheckRef.current = username;

    try {
      setCheckingUsername(true);

      const res: any = await api.auth.checkUsername(username);

      if (latestUsernameCheckRef.current !== username) {
        return !res.exists;
      }

      if (res.exists) {
        setUsernameExists(true);

        setValidationErrors((prev) => ({
          ...prev,
          username:
            "This username is already taken. Please choose a different username.",
        }));

        return false;
      }

      setUsernameExists(false);

      setValidationErrors((prev) => ({
        ...prev,
        username: "",
      }));

      return true;
    } catch (err) {
      console.error(err);

      if (latestUsernameCheckRef.current === username) {
        setValidationErrors((prev) => ({
          ...prev,
          username:
            "Could not check if this username is available. Please try again.",
        }));
      }

      return false;
    } finally {
      if (latestUsernameCheckRef.current === username) {
        setCheckingUsername(false);
      }
    }
  };

  // File upload state
  const [uploadedFiles, setUploadedFiles] = useState<{
    shareCodeScreenshot?: File;
    passport?: File;
    brp?: File;
    residenceCard?: File;
    drivingLicence?: File;
    termDatesDocument?: File;
    acceptanceLetter?: File;
    dbsCertificate?: File;
    salarySlip?: File;
  }>({});

  // Track if this is initial load (to prevent autosave during progress restoration)
  const [_isInitialLoad, setIsInitialLoad] = useState(true);

  // Track if form is currently being submitted
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isNextLoading, setIsNextLoading] = useState(false);
  const [checkingUsername, setCheckingUsername] = useState(false);

  const [usernameExists, setUsernameExists] = useState(false);

  // Prevents the application from being submitted twice
  const submittingRef = React.useRef(false);

  // Cache for base64 conversions so we never re-encode the same file twice
  const fileCacheRef = React.useRef<Record<string, string>>({});

  const fileCacheKey = (file: File) =>
    `${file.name}-${file.size}-${file.lastModified}`;

  const fileToBase64 = (file: File): Promise<string> => {
    const key = fileCacheKey(file);
    if (fileCacheRef.current[key]) {
      return Promise.resolve(fileCacheRef.current[key]);
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const result = reader.result as string;
        fileCacheRef.current[key] = result;
        resolve(result);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  // Collect all form data into a serializable object for autosave
  // Collect all form data into a serializable object for autosave
  const collectFormData = async (): Promise<any> => {
    console.time("Collect Form Data");

    // Convert uploaded files to base64
    const [
      shareCodeScreenshot,
      passport,
      brp,
      residenceCard,
      drivingLicence,
      termDatesDocument,
      dbsCertificate,
      salarySlip,
      acceptanceLetter,
    ] = await Promise.all([
      uploadedFiles.shareCodeScreenshot
        ? fileToBase64(uploadedFiles.shareCodeScreenshot)
        : null,

      uploadedFiles.passport ? fileToBase64(uploadedFiles.passport) : null,

      uploadedFiles.brp ? fileToBase64(uploadedFiles.brp) : null,

      uploadedFiles.residenceCard
        ? fileToBase64(uploadedFiles.residenceCard)
        : null,

      uploadedFiles.drivingLicence
        ? fileToBase64(uploadedFiles.drivingLicence)
        : null,

      uploadedFiles.termDatesDocument
        ? fileToBase64(uploadedFiles.termDatesDocument)
        : null,

      uploadedFiles.dbsCertificate
        ? fileToBase64(uploadedFiles.dbsCertificate)
        : null,

      uploadedFiles.salarySlip ? fileToBase64(uploadedFiles.salarySlip) : null,

      uploadedFiles.acceptanceLetter
        ? fileToBase64(uploadedFiles.acceptanceLetter)
        : null,
    ]);

    console.timeEnd("Collect Form Data");

    return {
      // Personal Details
      personalDetails,

      // Citizenship & Visa
      citizenshipStatus,
      visaType,
      visaOther,

      // Passport Photo
      passportPhoto,

      // Right to Work
      shareCode,

      // Student Visa
      uniName,
      courseName,
      termStart,
      termEnd,
      hasAgreedToHours,

      // Employment
      workPreference,
      availabilityToStart,
      preferredShiftPattern,
      employmentType,

      // National Insurance
      niNumber,
      noNiNumber,

      // Bank Details
      bankDetails,

      // DBS
      hasDBS,
      dbsConsent,

      // Declarations
      declarations,

      // Account
      accountDetails,

      // Employment Documents
      contractRead,
      contractAccepted,
      contractViewed,

      ethicsRead,
      ethicsAccepted,

      employeeSignature,

      // Uploaded Files (Base64 + Original File Names)

      shareCodeScreenshot,
      shareCodeScreenshotName: uploadedFiles.shareCodeScreenshot?.name ?? null,

      passport,
      passportName: uploadedFiles.passport?.name ?? null,

      brp,
      brpName: uploadedFiles.brp?.name ?? null,

      residenceCard,
      residenceCardName: uploadedFiles.residenceCard?.name ?? null,

      drivingLicence,
      drivingLicenceName: uploadedFiles.drivingLicence?.name ?? null,

      termDatesDocument,
      termDatesDocumentName: uploadedFiles.termDatesDocument?.name ?? null,

      acceptanceLetter,
      acceptanceLetterName: uploadedFiles.acceptanceLetter?.name ?? null,

      dbsCertificate,
      dbsCertificateName: uploadedFiles.dbsCertificate?.name ?? null,

      salarySlip,
      salarySlipName: uploadedFiles.salarySlip?.name ?? null,
    };
  };

  // Save progress when moving to next step
  const saveProgressOnStepChange = async (
    currentStep: number,
    isStepCompleted: boolean = false,
  ) => {
    if (!inviteToken) {
      console.log("[OnboardingFlow] Save skipped - no inviteToken");
      return;
    }

    try {
      const formData = await collectFormData();

      await api.invitations.saveProgress(
        inviteToken,
        currentStep,
        formData,
        isStepCompleted,
      );
    } catch (err: any) {
      console.error("[OnboardingFlow] Failed to save progress:", err);
      // The link expired while the form was open → stop here
      if (
        String(err?.message || "")
          .toLowerCase()
          .includes("expired")
      ) {
        handleLinkExpired(inviteToken);
      }
      // Otherwise don't block user flow if save fails
    }
  };

  // End the applicant's session and show the expired popup. The invite token
  // is kept so a page refresh shows the same message on the link page.
  const handleLinkExpired = (token: string | null) => {
    clearEmployeeSession();
    if (token) sessionStorage.setItem("onboardingToken", token);
    setLinkExpired(true);
  };

  // Removed debounced autosave - now only saves on step transitions

  // Load saved progress and resume from last completed step
  const loadSavedProgress = async (token?: string): Promise<number> => {
    // Use provided token or fall back to state
    const tokenToUse = token || inviteToken;

    if (!tokenToUse) {
      console.log("[OnboardingFlow] No inviteToken, starting from step 1");
      return 1;
    }

    try {
      console.log(
        `[OnboardingFlow] Loading progress for inviteToken: ${tokenToUse}`,
      );
      const response: any = await api.invitations.loadProgress(tokenToUse);
      console.log("[OnboardingFlow] Progress response:", response);

      if (response.success && response.hasProgress && response.progress) {
        const saved = response.progress;
        const formData = saved.formData || {};

        // Get the step to resume from FIRST (before restoring form data)
        const savedCurrentStep =
          saved.currentStep || saved.lastCompletedStep || 1;
        console.log(
          `[OnboardingFlow] Loading saved progress - currentStep: ${saved.currentStep}, lastCompletedStep: ${saved.lastCompletedStep}, savedCurrentStep: ${savedCurrentStep}`,
        );

        if (formData.contractRead !== undefined) {
          setContractRead(formData.contractRead);
        }

        if (formData.contractAccepted !== undefined) {
          setContractAccepted(formData.contractAccepted);
        }

        if (formData.contractViewed !== undefined) {
          setContractViewed(formData.contractViewed);
        }

        // Restore citizenshipStatus FIRST (needed for step calculation)
        if (formData.citizenshipStatus !== undefined) {
          setCitizenshipStatus(formData.citizenshipStatus);
        }

        // Restore all other form state
        if (formData.personalDetails) {
          setPersonalDetails(formData.personalDetails);
        }
        if (formData.accountDetails) {
          setAccountDetails(formData.accountDetails);
        }

        if (formData.visaType !== undefined) {
          setVisaType(formData.visaType);
        }
        if (formData.visaOther !== undefined) {
          setVisaOther(formData.visaOther);
        }
        if (formData.passportPhoto) {
          setPassportPhoto(formData.passportPhoto);
        }
        if (formData.shareCode !== undefined) {
          setShareCode(formData.shareCode);
        }
        if (formData.uniName !== undefined) {
          setUniName(formData.uniName);
        }
        if (formData.courseName !== undefined) {
          setCourseName(formData.courseName);
        }
        if (formData.termStart !== undefined) {
          setTermStart(formData.termStart);
        }
        if (formData.termEnd !== undefined) {
          setTermEnd(formData.termEnd);
        }
        if (formData.hasAgreedToHours !== undefined) {
          setHasAgreedToHours(formData.hasAgreedToHours);
        }
        if (formData.workPreference !== undefined) {
          setWorkPreference(formData.workPreference);
        }
        if (formData.availabilityToStart !== undefined) {
          setAvailabilityToStart(formData.availabilityToStart);
        }
        if (formData.bankDetails) {
          setBankDetails((prev) => ({ ...prev, ...formData.bankDetails }));
        }
        if (formData.niNumber !== undefined) {
          setNiNumber(formData.niNumber || "");
        }
        if (formData.noNiNumber !== undefined) {
          setNoNiNumber(!!formData.noNiNumber);
        }
        if (formData.preferredShiftPattern !== undefined) {
          setPreferredShiftPattern(formData.preferredShiftPattern);
        }
        if (formData.employmentType !== undefined) {
          setEmploymentType(formData.employmentType);
        }
        if (formData.hasDBS !== undefined) {
          setHasDBS(formData.hasDBS);
        }
        if (formData.dbsConsent !== undefined) {
          setDbsConsent(!!formData.dbsConsent);
        }
        if (formData.declarations) {
          setDeclarations(formData.declarations);
        }

        // Restore uploaded files from base64
        const restoredFiles: any = {};

        // Helper to convert base64 data URL to File object
        const base64ToFile = (
          base64: string,
          filename: string,
        ): File | null => {
          try {
            // base64 is already a data URL (data:image/png;base64,...)
            const arr = base64.split(",");
            const mime =
              arr[0].match(/:(.*?);/)?.[1] || "application/octet-stream";
            const bstr = atob(arr[1]);
            let n = bstr.length;
            const u8arr = new Uint8Array(n);
            while (n--) {
              u8arr[n] = bstr.charCodeAt(n);
            }
            return new File([u8arr], filename, { type: mime });
          } catch (err) {
            console.warn(
              `Failed to convert base64 to File for ${filename}:`,
              err,
            );
            return null;
          }
        };

        if (formData.shareCodeScreenshot && formData.shareCodeScreenshotName) {
          const file = base64ToFile(
            formData.shareCodeScreenshot,
            formData.shareCodeScreenshotName,
          );
          if (file) restoredFiles.shareCodeScreenshot = file;
        }
        if (formData.passport && formData.passportName) {
          const file = base64ToFile(formData.passport, formData.passportName);
          if (file) restoredFiles.passport = file;
        }
        if (formData.brp && formData.brpName) {
          const file = base64ToFile(formData.brp, formData.brpName);
          if (file) restoredFiles.brp = file;
        }
        if (formData.residenceCard && formData.residenceCardName) {
          const file = base64ToFile(
            formData.residenceCard,
            formData.residenceCardName,
          );
          if (file) restoredFiles.residenceCard = file;
        }
        if (formData.drivingLicence && formData.drivingLicenceName) {
          const file = base64ToFile(
            formData.drivingLicence,
            formData.drivingLicenceName,
          );
          if (file) restoredFiles.drivingLicence = file;
        }
        if (formData.termDatesDocument && formData.termDatesDocumentName) {
          const file = base64ToFile(
            formData.termDatesDocument,
            formData.termDatesDocumentName,
          );
          if (file) restoredFiles.termDatesDocument = file;
        }
        if (formData.acceptanceLetter && formData.acceptanceLetterName) {
          const file = base64ToFile(
            formData.acceptanceLetter,
            formData.acceptanceLetterName,
          );
          if (file) restoredFiles.acceptanceLetter = file;
        }
        if (formData.dbsCertificate && formData.dbsCertificateName) {
          const file = base64ToFile(
            formData.dbsCertificate,
            formData.dbsCertificateName,
          );
          if (file) restoredFiles.dbsCertificate = file;
        }
        if (formData.salarySlip && formData.salarySlipName) {
          const file = base64ToFile(
            formData.salarySlip,
            formData.salarySlipName,
          );
          if (file) restoredFiles.salarySlip = file;
        }
        setUploadedFiles(restoredFiles);

        // Restore step - resume from currentStep (where user was, even if not completed)
        // Calculate active steps based on restored citizenshipStatus (already set above)
        // This MUST match the getActiveSteps() logic exactly
        const restoredCitizenship = formData.citizenshipStatus;
        const restoredIsBritishOrIrish =
          restoredCitizenship === "UK Citizen" ||
          restoredCitizenship === "Irish Citizen";
        const restoredIsNonEU =
          restoredCitizenship === "Non-EU Citizen (Visa / BRP holder)";
        const restoredIsStudentVisa = formData.visaType === "Student Visa";

        // Build active steps array - MUST match getActiveSteps() logic
        const restoredActiveSteps = [1, 2];
        if (!restoredIsBritishOrIrish) restoredActiveSteps.push(3);
        if (restoredIsNonEU) restoredActiveSteps.push(4);
        if (restoredIsStudentVisa) restoredActiveSteps.push(5);
        restoredActiveSteps.push(6, 7, 8, 9, 10);

        // Determine resume step based on saved progress
        let resumeStep = savedCurrentStep;

        // If saved step is not in active steps (e.g., user changed citizenship status),
        // find the appropriate step to resume from
        if (!restoredActiveSteps.includes(savedCurrentStep)) {
          // Find the last completed step in the restored active steps
          const lastCompleted = saved.lastCompletedStep || 1;

          // Find the index of lastCompleted in restoredActiveSteps
          const lastCompletedIndex = restoredActiveSteps.indexOf(lastCompleted);

          if (
            lastCompletedIndex >= 0 &&
            lastCompletedIndex < restoredActiveSteps.length - 1
          ) {
            // Resume from the step after last completed (if available)
            resumeStep = restoredActiveSteps[lastCompletedIndex + 1];
          } else if (lastCompletedIndex >= 0) {
            // Last step was completed, stay on it
            resumeStep = restoredActiveSteps[lastCompletedIndex];
          } else {
            // Last completed step not in active steps, find closest
            const closestIndex = restoredActiveSteps.findIndex(
              (s) => s >= lastCompleted,
            );
            resumeStep =
              closestIndex >= 0
                ? restoredActiveSteps[closestIndex]
                : restoredActiveSteps[0];
          }
        }

        // Ensure resumeStep is valid
        if (!restoredActiveSteps.includes(resumeStep)) {
          resumeStep = restoredActiveSteps[0] || 1;
        }

        // Set step immediately (don't wait for timeout - this ensures it happens before render)
        console.log(
          `[OnboardingFlow] Resuming to step ${resumeStep} (saved currentStep: ${savedCurrentStep}, lastCompletedStep: ${saved.lastCompletedStep}, activeSteps: [${restoredActiveSteps.join(", ")}])`,
        );
        setStep(resumeStep);
        return resumeStep; // Return the step to resume from
      } else {
        console.log(
          "[OnboardingFlow] No saved progress found, starting from step 1",
        );
        return 1;
      }
    } catch (err: any) {
      console.error("[OnboardingFlow] Failed to load saved progress:", err);
      // If loading fails, start from step 1 (no resume)
      return 1;
    }
  };

  // Check for invitation token and JWT on mount
  // Note: EmployeeRouteGuard handles token verification, so we just need to load invitation data
  useEffect(() => {
    const loadInvitationData = async () => {
      // Get invite token from sessionStorage (EmployeeRouteGuard ensures it exists)
      const tokenFromStorage = sessionStorage.getItem("onboardingToken");
      const jwtToken = sessionStorage.getItem("employeeJWT");

      if (!tokenFromStorage || !jwtToken) {
        // No tokens - EmployeeRouteGuard will handle redirect
        setCheckingToken(false);
        setIsVerified(false);
        return;
      }

      setInviteToken(tokenFromStorage);

      try {
        // Get invitation details to pre-fill form
        const data: any = await api.invitations.getByToken(tokenFromStorage);
        setInvitation(data);

        // Accept VERIFIED or PENDING status (PENDING means OTP verified, form in progress)
        if (data.status === "VERIFIED" || data.status === "PENDING") {
          setIsVerified(true);
          // Pre-fill email and name from invitation
          if (data.email && !personalDetails.email) {
            setPersonalDetails((prev) => ({ ...prev, email: data.email }));
          }
          if (data.employeeName && !personalDetails.name) {
            setPersonalDetails((prev) => ({
              ...prev,
              name: data.employeeName,
            }));
          }

          // Load saved progress to resume from last step - MUST complete before setting checkingToken to false
          // Pass tokenFromStorage directly to avoid state timing issues
          const resumeStep = await loadSavedProgress(tokenFromStorage);

          // Always use the invited email (older saved progress may contain a
          // different, edited email)
          if (data.email) {
            setPersonalDetails((prev) => ({ ...prev, email: data.email }));
          }
          // Always set the step (even if it's 1) to ensure it's set before component renders

          console.log(
            `[OnboardingFlow] Setting step to ${resumeStep} before rendering form (current step state: ${step})`,
          );
          setStep(resumeStep);

          // Wait a bit longer to ensure state update is processed and prevent autosave from triggering

          await new Promise((resolve) => setTimeout(resolve, 300));
        } else if (data.status === "COMPLETED") {
          // Invitation already completed - redirect to thank you page
          onNavigate("THANK_YOU");
        } else if (data.status === "EXPIRED") {
          // Show a popup instead of redirecting (a redirect would send the
          // applicant straight back to the form)
          handleLinkExpired(tokenFromStorage);
        } else {
          // For other statuses, still allow access if EmployeeRouteGuard verified the token
          setIsVerified(true);
        }
      } catch (err: any) {
        console.error("Failed to load invitation:", err);
        // Even if invitation fetch fails, if EmployeeRouteGuard allowed access, proceed
        setIsVerified(true);
      } finally {
        setCheckingToken(false);
      }
    };

    loadInvitationData();
  }, []);

  // Removed cleanup for debounced autosave (no longer needed)

  // EmployeeRouteGuard handles token verification, so if we reach here, access is granted
  // If EmployeeRouteGuard allowed access, we should show the form regardless of invitation status
  // Use useEffect to handle the verification check (must be before conditional returns)
  useEffect(() => {
    if (inviteToken && !isVerified && !checkingToken) {
      // If EmployeeRouteGuard allowed access but invitation check failed, still allow form access
      // This can happen if there's a network issue but the JWT token is valid
      console.warn(
        "[OnboardingFlow] Invitation check failed but EmployeeRouteGuard allowed access. Proceeding with form.",
      );
      setIsVerified(true);
    }
  }, [inviteToken, isVerified, checkingToken]);

  // Mark initial load as complete after progress is loaded
  // Mark initial load as complete after progress is loaded
  useEffect(() => {
    if (isVerified && !checkingToken) {
      // Delay to ensure step restoration completes
      const timer = setTimeout(() => {
        setIsInitialLoad(false);
        console.log(
          "[OnboardingFlow] Initial load complete. Current step:",
          step,
        );
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [isVerified, checkingToken, step]);

  // Check username availability while the user types (debounced)
  useEffect(() => {
    if (step !== 2 || !accountDetails.username.trim()) {
      return;
    }

    const timer = setTimeout(() => {
      validateUsername();
    }, 500);

    return () => clearTimeout(timer);
  }, [accountDetails.username, step]);

  // Removed continuous autosave - now only saves on step transitions (handleNext)

  // Show auth page if token exists but not verified
  // ALL HOOKS MUST BE DECLARED BEFORE THIS POINT
  if (checkingToken) {
    return (
      <div className="min-h-screen bg-[#f2f6f9] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-8 text-center max-w-md w-full shadow-sm">
          <div className="size-16 bg-gray-50 rounded-full flex items-center justify-center mb-4 mx-auto">
            <span className="material-symbols-outlined text-gray-400 text-4xl animate-spin">
              hourglass_empty
            </span>
          </div>
          <p className="text-gray-600 font-semibold">Verifying invitation...</p>
        </div>
      </div>
    );
  }

  // Onboarding link expired (3 working days) → popup with no way back in
  if (linkExpired) {
    return <LinkExpiredPopup />;
  }

  const handlePhotoUpload = async (file: File | null) => {
    if (file) {
      // Shrink phone photos; the photo is stored with the staff record
      file = await compressImage(file, { maxDimension: 800 });
      // Validate file type
      if (!file.type.startsWith("image/")) {
        setValidationErrors((prev) => ({
          ...prev,
          passportPhoto: "Please upload an image file (JPG, PNG)",
        }));
        return;
      }
      // Validate file size (max 5MB)
      if (file.size > 5 * 1024 * 1024) {
        setValidationErrors((prev) => ({
          ...prev,
          passportPhoto: "Image size should be less than 5MB",
        }));
        return;
      }
      // Clear any previous errors
      setValidationErrors((prev) => ({ ...prev, passportPhoto: "" }));
      setPassportPhotoFile(file);
      // Convert to base64 for storage
      try {
        setPassportPhoto(await readAsDataUrl(file));
      } catch {
        setValidationErrors((prev) => ({
          ...prev,
          passportPhoto: "Error reading file. Please try again.",
        }));
      }
    } else {
      // Clear photo and file when null is passed
      setPassportPhoto(null);
      setPassportPhotoFile(null);
    }
  };

  const handleFileUpload = async (
    type:
      | "shareCodeScreenshot"
      | "passport"
      | "brp"
      | "residenceCard"
      | "drivingLicence"
      | "termDatesDocument"
      | "acceptanceLetter"
      | "dbsCertificate"
      | "salarySlip",
    file: File | null,
  ) => {
    if (!file) return;

    const compressed = await compressImage(file);

    if (!ALLOWED_UPLOAD_TYPES.includes(compressed.type)) {
      alert("Please upload a PDF, JPG or PNG file.");
      return;
    }
    if (compressed.size > MAX_UPLOAD_SIZE) {
      alert(
        `"${file.name}" is too large (${(compressed.size / 1024 / 1024).toFixed(1)} MB). Maximum size is 10 MB.`,
      );
      return;
    }

    setUploadedFiles((prev) => ({ ...prev, [type]: compressed }));
  };

  const removeUploadedFile = (
    type:
      | "shareCodeScreenshot"
      | "passport"
      | "brp"
      | "residenceCard"
      | "drivingLicence"
      | "termDatesDocument"
      | "acceptanceLetter"
      | "dbsCertificate"
      | "salarySlip",
  ) => {
    setUploadedFiles((prev) => ({
      ...prev,
      [type]: undefined,
    }));
  };

  const isBritishOrIrish =
    citizenshipStatus === "UK Citizen" || citizenshipStatus === "Irish Citizen";
  const isNonEU = citizenshipStatus === "Non-EU Citizen (Visa / BRP holder)";
  const isStudentVisa = visaType === "Student Visa";

  /**
   * Internal Logic Mapping:
   * 1: Citizenship
   * 2: Personal Details
   * 3: Right to Work (Skip if UK/Irish)
   * 4: Visa Type (Only if Non-EU)
   * 5: Student Visa Details (Only if Student Visa selected)
   * 6: Identity Proof
   * 7: Employment Type Choice
   * 8: DBS Check
   * 9: Employment Preferences (Availability)
   * 10: Declarations (FINAL STEP)
   */

  const getActiveSteps = () => {
    const steps = [1, 2];
    if (!isBritishOrIrish) steps.push(3);
    if (isNonEU) steps.push(4);
    if (isStudentVisa) steps.push(5);
    steps.push(6, 7, 8, 9, 10, 11);
    return steps;
  };

  const activeSteps = getActiveSteps();
  const totalSteps = activeSteps.length;
  const currentStepIndex = activeSteps.indexOf(step);
  const displayStep = currentStepIndex + 1;

  const handleNext = async () => {
    const valid = validateStep();

    if (!valid) {
      return;
    }

    // Username availability check on Personal Details step
    if (step === 2) {
      setIsNextLoading(true);

      const usernameIsValid = await validateUsername();

      setIsNextLoading(false);

      if (!usernameIsValid) {
        return;
      }
    }

    if (currentStepIndex < totalSteps - 1) {
      const nextStep = activeSteps[currentStepIndex + 1];

      setValidationErrors({});
      setStep(nextStep);

      if (inviteToken) {
        await saveProgressOnStepChange(step, true);
      }
    } else {
      setIsNextLoading(true);

      try {
        await submitApplication();
      } finally {
        setIsNextLoading(false);
      }
    }
  };

  const createDocument = async (
    file: File,
    id: string,
    name: string,
    type: "IMG" | "PDF",
    status: DocumentStatus = DocumentStatus.PENDING,
  ): Promise<Document> => {
    return {
      id,
      name,
      type,
      uploadDate: new Date().toISOString().split("T")[0],
      status,
      fileName: file.name,
      // Files are stored separately and the record keeps only a link,
      // because one MongoDB record cannot exceed 16 MB
      fileUrl: inviteToken
        ? (await api.files.uploadOnboarding(file, inviteToken)).url
        : await fileToBase64(file),
    };
  };

  // Sends the user back to Personal Details with the username error shown
  const showUsernameTakenError = (message: string) => {
    setUsernameExists(true);
    setValidationErrors({ username: message });
    setStep(2);
    alert(message);
  };

  const submitApplication = async () => {
    // Ignore repeated clicks while a submission is already running
    if (submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      // The onboarding link may have expired while the form was open
      if (inviteToken) {
        const latestInvitation: any =
          await api.invitations.getByToken(inviteToken);
        if (latestInvitation?.status === "EXPIRED") {
          handleLinkExpired(inviteToken);
          return;
        }
      }

      // The username may have been taken since it was checked on step 2
      const usernameCheck: any = await api.auth.checkUsername(
        accountDetails.username.trim(),
      );

      if (usernameCheck.exists) {
        showUsernameTakenError(
          "This username is already taken. Please choose a different username.",
        );
        return;
      }

      await processApplication();
    } catch (error: any) {
      console.error("Failed to submit application:", error);
      alert(
        `Failed to submit application: ${error.message || "Unknown error"}`,
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const processApplication = async () => {
    const applicationRef = `XPG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

    // Helper function to convert file to base64

    // Create documents array from uploaded files

    const today = new Date().toISOString().split("T")[0];

    // Process all files asynchronously

    // Wait for all files to be processed

    const overlayData = buildContractData({
      personalDetails,
      invitation,
      employeeSignature,
    });


    // ============================================================
    // 1. GENERATE SIGNED EMPLOYMENT CONTRACT
    // ============================================================

    const contractPdfBytes = await generateContract({
      pdfUrl: CONTRACT_PDF_URL,
      overlayFields: contractOverlayFields,
      overlayData,
      previewWidth: 850,
    });

    const contractBlob = new Blob([contractPdfBytes], {
      type: "application/pdf",
    });

    const contractFile = new File([contractBlob], "ContractorServicesAgreement.pdf", {
      type: "application/pdf",
    });

    // ============================================================
    // 2. GENERATE SIGNED EMPLOYEE ETHICS DOCUMENT
    // ============================================================

    const ethicsPdfBytes = await generateContract({
      pdfUrl: "/EmployeeEthics.pdf",
      overlayFields: ethicsOverlayFields,
      overlayData,
      previewWidth: 850,
    });

    const ethicsBlob = new Blob([ethicsPdfBytes], {
      type: "application/pdf",
    });

    const ethicsFile = new File([ethicsBlob], "EmployeeEthics.pdf", {
      type: "application/pdf",
    });

    const documents: Document[] = [];

    // Signed Employment Contract
    documents.push(
      await createDocument(
        contractFile,
        `contract-${Date.now()}`,
        "Signed Employment Contract",
        "PDF",
        // New application: every document waits for management approval
        DocumentStatus.PENDING,
      ),
    );

    // Signed Employee Ethics
    documents.push(
      await createDocument(
        ethicsFile,
        `ethics-${Date.now()}`,
        "Signed Employee Ethics",
        "PDF",
        DocumentStatus.PENDING,
      ),
    );

    if (uploadedFiles.passport) {
      documents.push(
        await createDocument(
          uploadedFiles.passport,
          `passport-${Date.now()}`,
          "Passport",
          "IMG",
        ),
      );
    }

    if (uploadedFiles.brp) {
      documents.push(
        await createDocument(
          uploadedFiles.brp,
          `brp-${Date.now()}`,
          "Biometric Residence Permit",
          "IMG",
        ),
      );
    }

    if (uploadedFiles.residenceCard) {
      documents.push(
        await createDocument(
          uploadedFiles.residenceCard,
          `residence-${Date.now()}`,
          "Residence Card",
          "IMG",
        ),
      );
    }

    if (uploadedFiles.drivingLicence) {
      documents.push(
        await createDocument(
          uploadedFiles.drivingLicence,
          `licence-${Date.now()}`,
          "Driving Licence",
          "IMG",
        ),
      );
    }

    if (uploadedFiles.shareCodeScreenshot) {
      documents.push(
        await createDocument(
          uploadedFiles.shareCodeScreenshot,
          `sharecode-${Date.now()}`,
          "Share Code Screenshot",
          "IMG",
        ),
      );
    }

    if (uploadedFiles.termDatesDocument) {
      documents.push(
        await createDocument(
          uploadedFiles.termDatesDocument,
          `termdates-${Date.now()}`,
          "Term Dates",
          "PDF",
        ),
      );
    }

    if (uploadedFiles.acceptanceLetter) {
      documents.push(
        await createDocument(
          uploadedFiles.acceptanceLetter,
          `acceptance-${Date.now()}`,
          "University Acceptance Letter",
          uploadedFiles.acceptanceLetter.type.startsWith("image/")
            ? "IMG"
            : "PDF",
        ),
      );
    }

    if (uploadedFiles.dbsCertificate) {
      documents.push(
        await createDocument(
          uploadedFiles.dbsCertificate,
          `dbs-${Date.now()}`,
          "DBS Certificate",
          "IMG",
          DocumentStatus.PENDING,
        ),
      );
    }

    if (uploadedFiles.salarySlip) {
      documents.push(
        await createDocument(
          uploadedFiles.salarySlip,
          `salary-${Date.now()}`,
          "Salary Slip",
          "PDF",
        ),
      );
    }

    const newCleaner: Cleaner = {
      id: Date.now().toString(),
      applicationRef: applicationRef,
      name: personalDetails.name,
      // Use the invited address so the ERP access email reaches the invitee
      email: (invitation?.email || personalDetails.email).trim().toLowerCase(),
      phoneNumber: personalDetails.phoneNumber,
      dob: personalDetails.dob,
      address: personalDetails.address,
      gender: personalDetails.gender || "Not specified",
      niNumber: noNiNumber ? undefined : normalizeNiNumber(niNumber),
      noNiNumber,
      startDate: new Date().toISOString().split("T")[0],
      employmentType: employmentType || EmploymentType.CONTRACTOR,
      verificationStatus: VerificationStatus.PENDING,
      dbsStatus: hasDBS ? DBSStatus.CLEARED : DBSStatus.NOT_STARTED,
      // Consent that a DBS check may be required (only asked when "No")
      dbsCheckConsent: hasDBS === false ? dbsConsent : undefined,
      location: "TBD",
      onboardingProgress: 100,
      citizenshipStatus: citizenshipStatus || "",
      visaType: visaType || undefined,
      visaOther: visaOther || undefined,
      shareCode: shareCode || undefined,
      uniName: uniName || undefined,
      contract: {
        read: contractRead,
        accepted: contractAccepted,
        acceptedAt: new Date().toISOString(),

        signedAt: new Date().toISOString(),

        version: "1.0",
      },
      courseName: courseName || undefined,
      termStart: termStart || undefined,
      termEnd: termEnd || undefined,
      workPreference: workPreference || undefined,
      preferredShiftPattern: preferredShiftPattern || undefined,
      // Map preferredShiftPattern to shiftType
      shiftType:
        preferredShiftPattern === "Mornings Only"
          ? "Morning"
          : preferredShiftPattern === "Afternoons Only"
            ? "Evening"
            : preferredShiftPattern === "Evenings / Weekends"
              ? "Night"
              : undefined, // If 'Any' or not set, leave as undefined for admin to set
      declarations: declarations,
      avatar:
        passportPhoto ||
        `https://ui-avatars.com/api/?name=${encodeURIComponent(personalDetails.name)}&background=2e4150&color=fff&size=150`,
      documents: documents,
      bankDetails: {
        accountHolderName: bankDetails.accountHolderName.trim(),
        bankName: bankDetails.bankName.trim(),
        sortCode: formatSortCode(bankDetails.sortCode),
        accountNumber: bankDetails.accountNumber.trim(),
        rollNumber: bankDetails.rollNumber.trim() || undefined,
      },
      accountDetails: {
        ...accountDetails,
        username: accountDetails.username.trim(),
      },
    };

    try {
      await addCleaner(newCleaner);

      // Mark invitation as completed if token exists
      if (inviteToken && invitation) {
        try {
          await api.invitations.complete(invitation.id, 100);

          // Clear saved progress after successful submission
          if (inviteToken) {
            try {
              await api.invitations.clearProgress(inviteToken);
              console.log(
                "[OnboardingFlow] Progress cleared after successful submission",
              );
            } catch (err) {
              console.warn("[OnboardingFlow] Failed to clear progress:", err);
              // Don't block completion if clearing fails
            }
          }
        } catch (err) {
          console.error("Failed to mark invitation as complete:", err);
          // Don't block submission if this fails
        }
      }

      // Clear employee session after successful submission
      clearEmployeeSession();

      // Store form data for PDF generation
      // Store only a lightweight reference to the submitted application.
      // The complete application is already saved in the database.

      // Save only a small pointer to the submitted application
      try {
        const submittedApplication = {
          cleanerId: newCleaner.id,
          applicationRef: applicationRef,
        };

        sessionStorage.removeItem("lastSubmittedForm");

        sessionStorage.setItem(
          "lastSubmittedApplication",
          JSON.stringify(submittedApplication),
        );

        // Also keep it in localStorage so the Thank You page still works
        // in a new tab or when the invitation link is opened again.
        localStorage.setItem(
          "lastSubmittedApplication",
          JSON.stringify(submittedApplication),
        );

        console.log(
          "[OnboardingFlow] Saved submitted application:",
          submittedApplication,
        );

        console.log(
          "[OnboardingFlow] Verify sessionStorage:",
          sessionStorage.getItem("lastSubmittedApplication"),
        );
      } catch (storageError) {
        console.warn(
          "Could not save submitted application reference:",
          storageError,
        );
      }

      // The application was already successfully saved to the database.
      // A sessionStorage failure must NOT make submission appear to fail.
      setIsSubmitting(false);
      onNavigate("THANK_YOU");
    } catch (error: any) {
      console.error("Failed to submit application:", error);
      setIsSubmitting(false);
      const errorMessage = error.message || "Unknown error";

      // Provide more helpful error messages
      if (
        error.status === 409 &&
        errorMessage.toLowerCase().includes("username")
      ) {
        showUsernameTakenError(errorMessage);
      } else if (errorMessage.includes("Cannot connect to server")) {
        alert(
          `❌ Backend server is not running!\n\n${errorMessage}\n\nPlease start the backend server:\n1. Open terminal in the 'backend' folder\n2. Run: npm install (if not done)\n3. Run: npm run dev\n4. Make sure MongoDB is running`,
        );
      } else {
        alert(`Failed to submit application: ${errorMessage}`);
      }
    }
  };

  const handleBack = () => {
    if (currentStepIndex > 0) {
      setStep(activeSteps[currentStepIndex - 1]);
    } else {
      onCancel();
    }
  };

  const renderStep = () => {
    switch (step) {
      case 1:
        return (
          <div className="space-y-4 sm:space-y-6">
            <h2 className="text-l font-semibold border-b pb-2 sm:pb-4 capitalize tracking-wider text-gray-500 text-base">
              Step 1: Citizenship / Immigration Status
            </h2>
            <div className="space-y-4">
              <p className="text-base font-semibold text-gray-700">
                What is your citizenship / immigration status?{" "}
                <span className="text-red-500">*</span>
              </p>
              <div className="grid grid-cols-1 gap-3">
                {[
                  "UK Citizen",
                  "Irish Citizen",
                  "EU / EEA Citizen",
                  "Non-EU Citizen (Visa / BRP holder)",
                  "Overseas Contractor (not working inside UK)",
                ].map((status) => (
                  <label
                    key={status}
                    className={`flex items-center p-4 border-2 rounded-xl cursor-pointer transition-all hover:bg-gray-50 ${
                      citizenshipStatus === status
                        ? "border-[#000] bg-blue-50/50"
                        : "border-gray-100 bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="citizenship"
                      className="size-5 text-[#135bec] focus:ring-[#000] border-gray-300"
                      checked={citizenshipStatus === status}
                      onChange={() => {
                        setCitizenshipStatus(status);
                        if (validationErrors.citizenshipStatus) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            citizenshipStatus: "",
                          }));
                        }
                        if (status !== "Non-EU Citizen (Visa / BRP holder)") {
                          setVisaType(null);
                          setVisaOther("");
                        }
                      }}
                    />
                    <span className="ml-3 text-sm font-semibold text-gray-900">
                      {status}
                    </span>
                  </label>
                ))}
              </div>
              {validationErrors.citizenshipStatus && (
                <p className="text-sm text-red-500">
                  {validationErrors.citizenshipStatus}
                </p>
              )}
            </div>
          </div>
        );
      case 2:
        return (
          <div className="space-y-6">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step 2: Personal Details
            </h2>
            <div className="col-span-1 md:col-span-2 mt-4">
              <div className="bg-[#f6f7fb] border border-[#e7ebf3] rounded-2xl p-5">
                <h3 className="text-sm font-bold text-[#2e4150] mb-4">
                  Portal Login Credentials
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Username */}
                  <div className="flex flex-col gap-2">
                    <label className="text-sm font-semibold text-gray-700">
                      Username <span className="text-red-500">*</span>
                    </label>

                    <input
                      type="text"
                      placeholder="Enter username"
                      value={accountDetails.username}
                      onChange={(e) => {
                        setAccountDetails((prev) => ({
                          ...prev,
                          username: e.target.value,
                        }));
                        // Clear the previous result until the new value is checked
                        setUsernameExists(false);
                        setValidationErrors((prev) => ({
                          ...prev,
                          username: "",
                        }));
                      }}
                      className={`h-12 rounded-xl border bg-white px-4 outline-none ${
                        validationErrors.username
                          ? "border-red-500"
                          : "border-[#e7ebf3]"
                      }`}
                    />
                    {validationErrors.username && (
                      <p className="text-sm text-red-500">
                        {validationErrors.username}
                      </p>
                    )}
                    {checkingUsername && (
                      <p className="text-xs text-blue-500">
                        Checking username...
                      </p>
                    )}
                  </div>

                  {/* Password */}
                  <div className="flex flex-col gap-2">
                    <label className="text-sm font-semibold text-gray-700">
                      Password <span className="text-red-500">*</span>
                    </label>

                    <input
                      type="password"
                      placeholder="Enter password"
                      value={accountDetails.password}
                      onChange={(e) =>
                        setAccountDetails((prev) => ({
                          ...prev,
                          password: e.target.value,
                        }))
                      }
                      className="h-12 rounded-xl border border-[#e7ebf3] bg-white px-4 outline-none"
                    />
                    {validationErrors.password && (
                      <p className="text-sm text-red-500">
                        {validationErrors.password}
                      </p>
                    )}
                  </div>
                </div>

                {/* Confirm Password */}
                <div className="mt-4 flex flex-col gap-2">
                  <label className="text-sm font-semibold text-gray-700">
                    Confirm Password <span className="text-red-500">*</span>
                  </label>

                  <input
                    type="password"
                    placeholder="Confirm password"
                    value={accountDetails.confirmPassword}
                    onChange={(e) =>
                      setAccountDetails((prev) => ({
                        ...prev,
                        confirmPassword: e.target.value,
                      }))
                    }
                    className="h-12 rounded-xl border border-[#e7ebf3] bg-white px-4 outline-none"
                  />
                  {validationErrors.confirmPassword && (
                    <p className="text-sm text-red-500">
                      {validationErrors.confirmPassword}
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              {/* Passport Size Photo Upload */}
              <div className="flex flex-col gap-2 col-span-1 md:col-span-2">
                <label className="text-base font-semibold text-gray-700">
                  Passport Size Photo <span className="text-red-500">*</span>
                </label>
                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  <div className="flex-shrink-0">
                    <label
                      className={`flex flex-col items-center justify-center w-32 h-40 border-2 border-dashed rounded-xl cursor-pointer transition-all overflow-hidden ${
                        validationErrors.passportPhoto
                          ? "border-red-500 bg-red-50"
                          : passportPhoto
                            ? "border-green-500 bg-green-50"
                            : "border-[#e7ebf3] bg-[#f6f6f8] hover:border-[#000]"
                      }`}
                    >
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          handlePhotoUpload(file || null);
                        }}
                      />
                      {passportPhoto ? (
                        <img
                          src={passportPhoto}
                          alt="Passport photo"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <>
                          <span className="material-symbols-outlined text-4xl text-gray-400 mb-2">
                            add_photo_alternate
                          </span>
                          <span className="text-xs text-gray-500 text-center px-2">
                            Click to upload
                          </span>
                        </>
                      )}
                    </label>
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-gray-600 mb-2">
                      Please upload a recent passport-size photograph (JPG, PNG,
                      max 100kb)
                    </p>
                    {passportPhotoFile && (
                      <div className="flex items-center gap-2 text-sm text-gray-500">
                        <span className="material-symbols-outlined text-base text-green-600">
                          check_circle
                        </span>
                        <span className="text-gray-700 font-medium">
                          {passportPhotoFile.name} (
                          {(passportPhotoFile.size / 1024).toFixed(2)} KB)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            handlePhotoUpload(null);
                            // Reset file input
                            const fileInput = document.getElementById(
                              "passport-photo-input",
                            ) as HTMLInputElement;
                            if (fileInput) {
                              fileInput.value = "";
                            }
                          }}
                          className="ml-2 text-red-500 hover:text-red-700 transition-colors"
                          title="Remove photo"
                        >
                          <span className="material-symbols-outlined text-base">
                            close
                          </span>
                        </button>
                      </div>
                    )}
                    {validationErrors.passportPhoto && (
                      <p className="text-sm text-red-500 mt-1">
                        {validationErrors.passportPhoto}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 col-span-1 md:col-span-2">
                <label className="text-base font-semibold text-gray-700">
                  Full Name (as per passport){" "}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  className={`form-input h-12 rounded-xl border px-4 py-2 outline-none ${
                    validationErrors.name
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-[#f6f6f8]"
                  }`}
                  placeholder="Enter your full legal name"
                  value={personalDetails.name}
                  onChange={(e) => {
                    setPersonalDetails((prev) => ({
                      ...prev,
                      name: e.target.value,
                    }));
                    if (validationErrors.name) {
                      setValidationErrors((prev) => ({ ...prev, name: "" }));
                    }
                  }}
                  required
                />
                {validationErrors.name && (
                  <p className="text-sm text-red-500">
                    {validationErrors.name}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-base font-semibold text-gray-700">
                  Date of Birth <span className="text-red-500">*</span>
                </label>
                <input
                  className={`form-input h-12 rounded-xl border px-4 py-2 outline-none ${
                    validationErrors.dob
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-[#f6f6f8]"
                  }`}
                  type="date"
                  value={personalDetails.dob}
                  onChange={(e) => {
                    setPersonalDetails((prev) => ({
                      ...prev,
                      dob: e.target.value,
                    }));
                    if (validationErrors.dob) {
                      setValidationErrors((prev) => ({ ...prev, dob: "" }));
                    }
                  }}
                  required
                />
                {validationErrors.dob && (
                  <p className="text-sm text-red-500">{validationErrors.dob}</p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-base font-semibold text-gray-700">
                  Gender <span className="text-red-500">*</span>
                </label>
                <select
                  className={`form-input h-12 rounded-xl border px-4 py-2 outline-none ${
                    validationErrors.gender
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-[#f6f6f8]"
                  }`}
                  value={personalDetails.gender}
                  onChange={(e) => {
                    setPersonalDetails((prev) => ({
                      ...prev,
                      gender: e.target.value,
                    }));
                    if (validationErrors.gender) {
                      setValidationErrors((prev) => ({ ...prev, gender: "" }));
                    }
                  }}
                  required
                >
                  <option value="">Select</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                  <option value="Prefer not to say">Prefer not to say</option>
                </select>
                {validationErrors.gender && (
                  <p className="text-sm text-red-500">
                    {validationErrors.gender}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-base font-semibold text-gray-700">
                  Phone Number <span className="text-red-500">*</span>
                </label>
                <input
                  className={`form-input h-12 rounded-xl border px-4 py-2 outline-none ${
                    validationErrors.phoneNumber
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-[#f6f6f8]"
                  } focus:ring-[#135bec]`}
                  type="tel"
                  placeholder="+44 7000 000000"
                  value={personalDetails.phoneNumber}
                  onChange={(e) => {
                    setPersonalDetails((prev) => ({
                      ...prev,
                      phoneNumber: e.target.value,
                    }));
                    if (validationErrors.phoneNumber) {
                      setValidationErrors((prev) => ({
                        ...prev,
                        phoneNumber: "",
                      }));
                    }
                  }}
                  required
                />
                {validationErrors.phoneNumber && (
                  <p className="text-sm text-red-500">
                    {validationErrors.phoneNumber}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 col-span-1 md:col-span-2">
                <label className="text-base font-semibold text-gray-700">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <input
                  className={`form-input h-12 rounded-xl border px-4 py-2 outline-none ${
                    validationErrors.email
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-[#f6f6f8]"
                  } focus:ring-[#135bec] read-only:text-gray-500 read-only:cursor-not-allowed`}
                  type="email"
                  placeholder="email@example.com"
                  value={personalDetails.email}
                  // The account and ERP login email go to the invited address,
                  // so it cannot be changed here
                  readOnly={!!invitation?.email}
                  title={
                    invitation?.email
                      ? "This is the email address your invitation was sent to"
                      : undefined
                  }
                  onChange={(e) => {
                    setPersonalDetails((prev) => ({
                      ...prev,
                      email: e.target.value,
                    }));
                    if (validationErrors.email) {
                      setValidationErrors((prev) => ({ ...prev, email: "" }));
                    }
                  }}
                  required
                />
                {validationErrors.email && (
                  <p className="text-sm text-red-500">
                    {validationErrors.email}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 col-span-1 md:col-span-2">
                <label className="text-base font-semibold text-gray-700">
                  National Insurance Number{" "}
                  {!noNiNumber && <span className="text-red-500">*</span>}
                </label>
                <input
                  className={`form-input h-12 rounded-xl border px-4 py-2 outline-none uppercase tracking-wider ${
                    validationErrors.niNumber
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-[#f6f6f8]"
                  } focus:ring-[#135bec] disabled:opacity-50`}
                  type="text"
                  autoComplete="off"
                  placeholder="QQ 12 34 56 C"
                  maxLength={13}
                  disabled={noNiNumber}
                  value={formatNiNumber(niNumber)}
                  onChange={(e) => {
                    setNiNumber(normalizeNiNumber(e.target.value));
                    if (validationErrors.niNumber) {
                      setValidationErrors((prev) => ({
                        ...prev,
                        niNumber: "",
                      }));
                    }
                  }}
                />
                <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer w-fit">
                  <input
                    type="checkbox"
                    className="size-4 rounded"
                    checked={noNiNumber}
                    onChange={(e) => {
                      setNoNiNumber(e.target.checked);
                      if (e.target.checked) setNiNumber("");
                      if (validationErrors.niNumber) {
                        setValidationErrors((prev) => ({
                          ...prev,
                          niNumber: "",
                        }));
                      }
                    }}
                  />
                  I don't have a National Insurance number yet
                </label>
                {validationErrors.niNumber && (
                  <p className="text-sm text-red-500">
                    {validationErrors.niNumber}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2 col-span-1 md:col-span-2">
                <label className="text-base font-semibold text-gray-700">
                  Current Address <span className="text-red-500">*</span>
                </label>
                <textarea
                  className={`form-textarea rounded-xl border px-4 py-2 outline-none p-4 min-h-[100px] ${
                    validationErrors.address
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-[#f6f6f8]"
                  } focus:ring-[#135bec]`}
                  placeholder="Street name, house number, city, and postcode"
                  rows={3}
                  value={personalDetails.address}
                  onChange={(e) => {
                    setPersonalDetails((prev) => ({
                      ...prev,
                      address: e.target.value,
                    }));
                    if (validationErrors.address) {
                      setValidationErrors((prev) => ({ ...prev, address: "" }));
                    }
                  }}
                  required
                ></textarea>
                {validationErrors.address && (
                  <p className="text-sm text-red-500">
                    {validationErrors.address}
                  </p>
                )}
              </div>

              {/* Passport Size Photo Upload */}
              {/* <div className="flex flex-col gap-2 col-span-1 md:col-span-2">
                <label className="text-base font-semibold text-gray-700">Passport Size Photo <span className="text-red-500">*</span></label>
                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  <div className="flex-shrink-0">
                    <label className={`flex flex-col items-center justify-center w-32 h-40 border-2 border-dashed rounded-xl cursor-pointer transition-all overflow-hidden ${
                      validationErrors.passportPhoto 
                        ? 'border-red-500 bg-red-50' 
                        : passportPhoto
                        ? 'border-green-500 bg-green-50'
                        : 'border-[#e7ebf3] bg-[#f6f6f8] hover:border-[#000]'
                    }`}>
                      <input 
                        type="file" 
                        accept="image/*" 
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          handlePhotoUpload(file || null);
                        }}
                      />
                      {passportPhoto ? (
                        <img src={passportPhoto} alt="Passport photo" className="w-full h-full object-cover" />
                      ) : (
                        <>
                          <span className="material-symbols-outlined text-4xl text-gray-400 mb-2">add_photo_alternate</span>
                          <span className="text-xs text-gray-500 text-center px-2">Click to upload</span>
                        </>
                      )}
                    </label>
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-gray-600 mb-2">
                      Please upload a recent passport-size photograph (JPG, PNG, max 5MB)
                    </p>
                    {passportPhotoFile && (
                      <div className="flex items-center gap-2 text-sm text-gray-500">
                        <span className="material-symbols-outlined text-base text-green-600">check_circle</span>
                        <span className="text-gray-700 font-medium">{passportPhotoFile.name} ({(passportPhotoFile.size / 1024).toFixed(2)} KB)</span>
                        <button
                          type="button"
                          onClick={() => {
                            handlePhotoUpload(null);
                            // Reset file input
                            const fileInput = document.getElementById('passport-photo-input') as HTMLInputElement;
                            if (fileInput) {
                              fileInput.value = '';
                            }
                          }}
                          className="ml-2 text-red-500 hover:text-red-700 transition-colors"
                          title="Remove photo"
                        >
                          <span className="material-symbols-outlined text-base">close</span>
                        </button>
                      </div>
                    )}
                    {validationErrors.passportPhoto && (
                      <p className="text-sm text-red-500 mt-1">{validationErrors.passportPhoto}</p>
                    )}
                  </div>
                </div>
              </div> */}
            </div>

            {/* UK Bank Details */}
            <div className="bg-[#f6f7fb] border border-[#e7ebf3] rounded-2xl p-5 sm:p-6 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-[#2e4150]">
                  Bank Details (for salary payments)
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  Enter the UK bank or building society account your salary
                  should be paid into. The account should be in your own name.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(
                  [
                    {
                      key: "accountHolderName",
                      label: "Account Holder Name",
                      placeholder: "As shown on your bank card",
                      required: true,
                      inputMode: "text",
                    },
                    {
                      key: "bankName",
                      label: "Bank / Building Society Name",
                      placeholder: "e.g. Barclays, HSBC, Nationwide",
                      required: true,
                      inputMode: "text",
                    },
                    {
                      key: "sortCode",
                      label: "Sort Code",
                      placeholder: "12-34-56",
                      required: true,
                      inputMode: "numeric",
                    },
                    {
                      key: "accountNumber",
                      label: "Account Number",
                      placeholder: "8 digits",
                      required: true,
                      inputMode: "numeric",
                    },
                    {
                      key: "rollNumber",
                      label: "Building Society Roll Number",
                      placeholder: "Only if your building society uses one",
                      required: false,
                      inputMode: "text",
                    },
                  ] as const
                ).map((field) => (
                  <div key={field.key} className="flex flex-col gap-2">
                    <label className="text-sm font-semibold text-gray-700">
                      {field.label}{" "}
                      {field.required ? (
                        <span className="text-red-500">*</span>
                      ) : (
                        <span className="text-gray-400 font-normal">
                          (optional)
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      inputMode={field.inputMode}
                      autoComplete="off"
                      maxLength={
                        field.key === "sortCode"
                          ? 8
                          : field.key === "accountNumber"
                            ? 8
                            : field.key === "rollNumber"
                              ? 18
                              : 70
                      }
                      placeholder={field.placeholder}
                      value={bankDetails[field.key]}
                      onChange={(e) => {
                        let value = e.target.value;
                        if (field.key === "sortCode") {
                          value = formatSortCode(value);
                        } else if (field.key === "accountNumber") {
                          value = value.replace(/\D/g, "").slice(0, 8);
                        }
                        setBankDetails((prev) => ({
                          ...prev,
                          [field.key]: value,
                        }));
                        if (validationErrors[field.key]) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            [field.key]: "",
                          }));
                        }
                      }}
                      className={`h-12 rounded-xl border bg-white px-4 text-sm font-semibold outline-none ${
                        validationErrors[field.key]
                          ? "border-red-500 bg-red-50"
                          : "border-[#e7ebf3]"
                      }`}
                    />
                    {validationErrors[field.key] && (
                      <p className="text-sm text-red-500">
                        {validationErrors[field.key]}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      case 3:
        return (
          <div className="space-y-6">
            <h2 className="text-l font-semibold border-b pb-2 sm:pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: Right to Work Verification
            </h2>
            <div className="border-2 border-[#425361]/20 rounded-2xl overflow-hidden shadow-sm">
              <div className="bg-[#425361] px-4 py-2.5 sm:p-5 text-white">
                <div className="flex items-center gap-3">
                  <span className="material-symbols-outlined font-bold text-2xl">
                    verified_user
                  </span>
                  <div>
                    <h3 className="font-black font-bold tracking-widest text-sm text-white">
                      Right to Work – Share Code
                    </h3>
                    {/* <p className="text-[10px] text-white/80 font-bold uppercase tracking-tight">
                      (How to get it)
                    </p> */}
                  </div>
                </div>
              </div>
              <div className="p-4 sm:p-8 space-y-6 bg-white">
                <div className="bg-blue-50 border border-[#c7c7c7] p-2 sm:p-5 rounded-xl text-[14px] text-black font-medium leading-relaxed">
                  <p className="font-bold mb-1">
                    Since you are not a UK or Irish citizen, you must provide a
                    Share Code from the UK Government website.
                  </p>
                  <p className="text-[14px] font-semibold font-black  text-gray-600">
                    This is required by the UK Home Office
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8  ">
                  <div className="space-y-6">
                    <h4 className="text-sm font-semibold font-black text-[#000] uppercase tracking-widest mb-4 flex items-center gap-2">
                      Required Steps
                    </h4>
                    <div className="space-y-4 text-[11px] text-gray-500 leading-normal">
                      <p>
                        1. Go to{" "}
                        <a
                          href="https://www.gov.uk/prove-right-to-work"
                          target="_blank"
                          className="text-blue-500 underline font-bold"
                        >
                          gov.uk/prove-right-to-work
                        </a>
                      </p>
                      <p>2. Sign in with BRP/UKVI details</p>
                      <p>3. Generate a Share Code (e.g. AB12CDE3)</p>
                      <p>4. Take a screenshot showing your photo and code</p>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="flex flex-col gap-2">
                      <label className="text-xs font-black uppercase tracking-widest text-gray-700">
                        9-Character Share Code *
                      </label>
                      <input
                        className={`form-input h-11 rounded-lg border text-sm font-mono font-black tracking-widest px-4 py-2 outline-none ${
                          validationErrors.shareCode
                            ? "border-red-500 bg-red-50"
                            : "border-[#e7ebf3] bg-gray-50"
                        }`}
                        placeholder="AB12CDE3"
                        maxLength={9}
                        value={shareCode}
                        onChange={(e) => {
                          setShareCode(e.target.value.toUpperCase());
                          if (validationErrors.shareCode) {
                            setValidationErrors((prev) => ({
                              ...prev,
                              shareCode: "",
                            }));
                          }
                        }}
                        required
                      />
                      {validationErrors.shareCode && (
                        <p className="text-sm text-red-500">
                          {validationErrors.shareCode}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-2">
                      <label className="text-xs font-black uppercase tracking-widest text-gray-700">
                        Screenshot Upload *
                      </label>
                      <label
                        className={`flex items-center justify-center gap-2 h-24 rounded-lg border-2 border-dashed transition-all cursor-pointer ${
                          validationErrors.shareCodeScreenshot
                            ? "border-red-500 bg-red-50"
                            : "border-[#e7ebf3] bg-gray-50 text-gray-400 hover:border-[#000]"
                        }`}
                      >
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              handleFileUpload("shareCodeScreenshot", file);
                              if (validationErrors.shareCodeScreenshot) {
                                setValidationErrors((prev) => ({
                                  ...prev,
                                  shareCodeScreenshot: "",
                                }));
                              }
                            }
                          }}
                        />
                        <span className="material-symbols-outlined text-3xl">
                          add_photo_alternate
                        </span>
                        <span className="text-xs font-bold">
                          {uploadedFiles.shareCodeScreenshot ? (
                            <div className="flex items-center gap-2">
                              <span className="truncate max-w-[180px]">
                                {uploadedFiles.shareCodeScreenshot.name}
                              </span>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  removeUploadedFile("shareCodeScreenshot");
                                }}
                                className="text-red-500 hover:text-red-700"
                              >
                                <span className="material-symbols-outlined text-base">
                                  close
                                </span>
                              </button>
                            </div>
                          ) : (
                            "Upload Screenshot"
                          )}
                        </span>
                      </label>
                      {validationErrors.shareCodeScreenshot && (
                        <p className="text-sm text-red-500">
                          {validationErrors.shareCodeScreenshot}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      case 4:
        return (
          <div className="space-y-6">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: Visa Type
            </h2>
            <div className="space-y-4">
              <p className="text-sm font-bold text-gray-700">
                What is your visa type? <span className="text-red-500">*</span>
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  "Student Visa",
                  "Skilled Worker Visa",
                  "Graduate Visa",
                  "Dependant Visa",
                  "Other",
                ].map((type) => (
                  <label
                    key={type}
                    className={`flex items-center p-4 border-2 rounded-xl cursor-pointer transition-all hover:bg-gray-50 ${
                      visaType === type
                        ? "border-[#000] bg-blue-50/50"
                        : "border-gray-100 bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="visaType"
                      className="size-5 text-[#135bec] focus:ring-[#135bec] border-gray-300"
                      checked={visaType === type}
                      onChange={() => {
                        setVisaType(type);
                        if (validationErrors.visaType) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            visaType: "",
                          }));
                        }
                      }}
                    />
                    <span className="ml-3 text-sm font-semibold text-gray-900">
                      {type}
                    </span>
                  </label>
                ))}
              </div>
              {validationErrors.visaType && (
                <p className="text-sm text-red-500">
                  {validationErrors.visaType}
                </p>
              )}
              {visaType === "Other" && (
                <div className="mt-4 animate-in slide-in-from-top-2 duration-300">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-500 mb-2 block">
                    Please Specify Visa Type
                  </label>
                  <input
                    className={`form-input w-full px-4 py-2 outline-none h-12 rounded-xl border bg-gray-50 focus:ring-[#135bec] ${
                      validationErrors.visaOther
                        ? "border-red-500 bg-red-50"
                        : "border-[#e7ebf3]"
                    }`}
                    placeholder="Enter visa category"
                    value={visaOther}
                    onChange={(e) => {
                      setVisaOther(e.target.value);
                      if (validationErrors.visaOther) {
                        setValidationErrors((prev) => ({
                          ...prev,
                          visaOther: "",
                        }));
                      }
                    }}
                  />
                  {validationErrors.visaOther && (
                    <p className="text-sm text-red-500 mt-1">
                      {validationErrors.visaOther}
                    </p>
                  )}
                </div>
              )}
              {validationErrors.visaType && (
                <p className="text-sm text-red-500 mt-2">
                  {validationErrors.visaType}
                </p>
              )}
            </div>
          </div>
        );
      case 5:
        return (
          <div className="space-y-8">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: Student Visa Section
            </h2>

            <div className="space-y-6">
              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 flex items-start gap-3">
                <span className="material-symbols-outlined text-[#135bec]">
                  school
                </span>
                <div className="text-xs text-blue-900 font-medium leading-relaxed">
                  <p className="font-bold">University Details Required</p>
                  <p className="opacity-80">
                    As a Student Visa holder, we must verify your term dates to
                    ensure compliance with UKVI working hour restrictions.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-700">
                    University / College Name *
                  </label>
                  <input
                    className={`form-input h-12 p-4 rounded-xl border bg-white focus:ring-[#135bec] text-sm font-semibold ${
                      validationErrors.uniName
                        ? "border-red-500 bg-red-50"
                        : "border-[#e7ebf3]"
                    }`}
                    placeholder="e.g. University of London"
                    value={uniName}
                    onChange={(e) => {
                      setUniName(e.target.value);
                      if (validationErrors.uniName) {
                        setValidationErrors((prev) => ({
                          ...prev,
                          uniName: "",
                        }));
                      }
                    }}
                  />
                  {validationErrors.uniName && (
                    <p className="text-sm text-red-500">
                      {validationErrors.uniName}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-700">
                    Course Name *
                  </label>
                  <input
                    className={`form-input h-12 rounded-xl p-4 border bg-white focus:ring-[#135bec] text-sm font-semibold ${
                      validationErrors.courseName
                        ? "border-red-500 bg-red-50"
                        : "border-[#e7ebf3]"
                    }`}
                    placeholder="e.g. BSc Computer Science"
                    value={courseName}
                    onChange={(e) => {
                      setCourseName(e.target.value);
                      if (validationErrors.courseName) {
                        setValidationErrors((prev) => ({
                          ...prev,
                          courseName: "",
                        }));
                      }
                    }}
                  />
                  {validationErrors.courseName && (
                    <p className="text-sm text-red-500">
                      {validationErrors.courseName}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-700 text-[#135bec]">
                    Term Start Date *
                  </label>
                  <input
                    type="date"
                    className={`form-input h-12 rounded-xl p-4 border bg-white focus:ring-[#135bec] text-sm font-semibold ${
                      validationErrors.termStart
                        ? "border-red-500 bg-red-50"
                        : "border-[#e7ebf3]"
                    }`}
                    value={termStart}
                    onChange={(e) => {
                      setTermStart(e.target.value);
                      if (validationErrors.termStart) {
                        setValidationErrors((prev) => ({
                          ...prev,
                          termStart: "",
                        }));
                      }
                    }}
                  />
                  {validationErrors.termStart && (
                    <p className="text-sm text-red-500">
                      {validationErrors.termStart}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-xs font-black uppercase tracking-widest text-gray-700 text-[#135bec]">
                    Term End Date *
                  </label>
                  <input
                    type="date"
                    className={`form-input h-12 rounded-xl p-4 border bg-white focus:ring-[#135bec] text-sm font-semibold ${
                      validationErrors.termEnd
                        ? "border-red-500 bg-red-50"
                        : "border-[#e7ebf3]"
                    }`}
                    value={termEnd}
                    onChange={(e) => {
                      setTermEnd(e.target.value);
                      if (validationErrors.termEnd) {
                        setValidationErrors((prev) => ({
                          ...prev,
                          termEnd: "",
                        }));
                      }
                    }}
                  />
                  {validationErrors.termEnd && (
                    <p className="text-sm text-red-500">
                      {validationErrors.termEnd}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <label className="text-xs font-black uppercase tracking-widest text-gray-700">
                  Upload Official Term Dates Document *
                </label>
                <label
                  className={`p-8 border-2 border-dashed rounded-2xl transition-all cursor-pointer group flex flex-col items-center justify-center text-center ${
                    validationErrors.termDatesDocument
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-gray-50/50 hover:bg-gray-50 hover:border-[#135bec]"
                  }`}
                >
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        handleFileUpload("termDatesDocument", file);
                        if (validationErrors.termDatesDocument) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            termDatesDocument: "",
                          }));
                        }
                      }
                    }}
                  />
                  <span className="material-symbols-outlined text-4xl text-gray-300 group-hover:text-[#135bec] transition-colors mb-2">
                    upload_file
                  </span>
                  <p className="text-sm font-bold text-gray-600 group-hover:text-gray-900">
                    {uploadedFiles.termDatesDocument ? (
                      <div className="flex items-center justify-center gap-2">
                        <span className="truncate max-w-[200px]">
                          {uploadedFiles.termDatesDocument.name}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            removeUploadedFile("termDatesDocument");
                          }}
                          className="text-red-500 hover:text-red-700 transition-colors"
                        >
                          <span className="material-symbols-outlined text-base">
                            close
                          </span>
                        </button>
                      </div>
                    ) : (
                      "Click to upload document"
                    )}
                  </p>
                  <p className="text-[10px] text-gray-400 mt-1 uppercase tracking-tight">
                    Letter / Timetable / Official Email (PDF, JPG, PNG)
                  </p>
                </label>
                {validationErrors.termDatesDocument && (
                  <p className="text-sm text-red-500">
                    {validationErrors.termDatesDocument}
                  </p>
                )}
              </div>

              <div className="space-y-4">
                <label className="text-xs font-black uppercase tracking-widest text-gray-700">
                  Upload University Acceptance Letter{" "}
                  <span className="normal-case tracking-normal font-semibold text-gray-400">
                    (optional)
                  </span>
                </label>
                <label
                  className={`p-8 border-2 border-dashed rounded-2xl transition-all cursor-pointer group flex flex-col items-center justify-center text-center ${
                    validationErrors.acceptanceLetter
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3] bg-gray-50/50 hover:bg-gray-50 hover:border-[#135bec]"
                  }`}
                >
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        handleFileUpload("acceptanceLetter", file);
                        if (validationErrors.acceptanceLetter) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            acceptanceLetter: "",
                          }));
                        }
                      }
                    }}
                  />
                  <span className="material-symbols-outlined text-4xl text-gray-300 group-hover:text-[#135bec] transition-colors mb-2">
                    upload_file
                  </span>
                  <p className="text-sm font-bold text-gray-600 group-hover:text-gray-900">
                    {uploadedFiles.acceptanceLetter ? (
                      <span className="flex items-center justify-center gap-2">
                        <span className="truncate max-w-[200px]">
                          {uploadedFiles.acceptanceLetter.name}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            removeUploadedFile("acceptanceLetter");
                          }}
                          className="text-red-500 hover:text-red-700 transition-colors"
                        >
                          <span className="material-symbols-outlined text-base">
                            close
                          </span>
                        </button>
                      </span>
                    ) : (
                      "Click to upload document"
                    )}
                  </p>
                  <p className="text-[10px] text-gray-400 mt-1 uppercase tracking-tight">
                    Offer / Acceptance Letter or CAS Statement (PDF, JPG, PNG)
                  </p>
                </label>
                {validationErrors.acceptanceLetter && (
                  <p className="text-sm text-red-500">
                    {validationErrors.acceptanceLetter}
                  </p>
                )}
              </div>

              <label
                className={`flex items-start gap-4 p-5 border-2 rounded-2xl cursor-pointer transition-all group ${
                  validationErrors.hasAgreedToHours
                    ? "border-red-500 bg-red-50"
                    : "border-[#135bec]/10 bg-[#135bec]/5 hover:bg-[#135bec]/10"
                }`}
              >
                <input
                  type="checkbox"
                  className="size-6 rounded-lg text-[#000000] focus:ring-[#0f0f10] mt-0.5"
                  checked={hasAgreedToHours}
                  onChange={(e) => {
                    setHasAgreedToHours(e.target.checked);
                    if (validationErrors.hasAgreedToHours) {
                      setValidationErrors((prev) => ({
                        ...prev,
                        hasAgreedToHours: "",
                      }));
                    }
                  }}
                />
                <div className="flex-1">
                  <p className="text-md font-black font-bold text-gray-900 leading-tight">
                    Working Hours Declaration
                  </p>
                  <p className="text-xs text-[#135bec] font-bold mt-1">
                    I understand I can work a maximum of 20 hours per week
                    during term time.
                  </p>
                </div>
              </label>
              {validationErrors.hasAgreedToHours && (
                <p className="text-sm text-red-500">
                  {validationErrors.hasAgreedToHours}
                </p>
              )}
            </div>
          </div>
        );
      case 6:
        return (
          <div className="space-y-6">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: Identity Proof
            </h2>
            <div className="space-y-6">
              <div className="p-4 bg-[#f2f6f9] rounded-xl border border-gray-100">
                <p className="text-base font-bold text-gray-800">
                  Upload one (Required):
                </p>
                <p className="text-base text-gray-500 mt-1">
                  Upload a clear photo or scan of any one of the following
                  identity documents for identity verification (Max 100KB).
                </p>
              </div>
              {validationErrors.identityProof && (
                <div className="p-4 bg-red-50 border border-red-200 rounded-xl">
                  <p className="text-sm text-red-600 font-semibold">
                    {validationErrors.identityProof}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    title: "Passport",
                    sub: "Standard identity document",
                    icon: "menu_book",
                    key: "passport" as const,
                  },
                  {
                    title: "Biometric Residence Permit (BRP)",
                    sub: "Issued to non-UK nationals",
                    icon: "badge",
                    key: "brp" as const,
                  },
                  {
                    title: "UK Residence Card / Frontier Worker Permit",
                    sub: "For eligible non-UK residents",
                    icon: "perm_identity",
                    key: "residenceCard" as const,
                  },
                  {
                    title: "Driving Licence",
                    sub: "Full or Provisional",
                    icon: "directions_car",
                    key: "drivingLicence" as const,
                  },
                ].map((doc) => (
                  <div
                    key={doc.title}
                    className="p-4 sm:p-5 border-2 border-[#e7ebf3] rounded-2xl bg-white hover:border-[#000] transition-all cursor-pointer group shadow-sm flex items-start gap-4"
                  >
                    <div className="size-12 bg-gray-50 text-gray-400 group-hover:bg-blue-50 group-hover:text-[#000] rounded-xl flex items-center justify-center shrink-0 transition-colors">
                      <span className="material-symbols-outlined text-2xl">
                        {doc.icon}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-base font-semibold font-black text-gray-900 leading-tight group-hover:text-[#000] transition-colors">
                        {doc.title}
                      </p>
                      <p className="text-[14px] text-gray-500 mt-1 leading-relaxed">
                        {doc.sub}
                      </p>
                      <label className="mt-4 flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#000] cursor-pointer">
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              handleFileUpload(doc.key, file);
                              if (validationErrors.identityProof) {
                                setValidationErrors((prev) => ({
                                  ...prev,
                                  identityProof: "",
                                }));
                              }
                            }
                          }}
                        />
                        <span className="material-symbols-outlined text-sm font-bold">
                          cloud_upload
                        </span>
                        {uploadedFiles[doc.key] ? (
                          <div className="flex items-center gap-2">
                            <span className="truncate max-w-[150px]">
                              {uploadedFiles[doc.key]!.name}
                            </span>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                removeUploadedFile(doc.key);
                              }}
                              className="text-red-500 hover:text-red-700 transition-colors"
                            >
                              <span className="material-symbols-outlined text-sm">
                                close
                              </span>
                            </button>
                          </div>
                        ) : (
                          "Upload File"
                        )}
                      </label>
                    </div>
                  </div>
                ))}
              </div>

              {/* Salary Slip Section - Required */}
              <div className="mt-8 pt-8 border-t border-gray-200">
                <div className="p-4 bg-blue-50/50 rounded-xl border border-blue-100 mb-4">
                  <p className="text-base font-bold text-gray-800">
                    Last 3 Month Salary Slip{" "}
                    <span className="text-red-500">*</span>
                  </p>
                  <p className="text-base text-gray-500 mt-1">
                    Please upload your last 3 months of salary slips. This is a
                    required document for verification.
                  </p>
                </div>
                {validationErrors.salarySlip && (
                  <div className="p-4 bg-red-50 border border-red-200 rounded-xl mb-4">
                    <p className="text-sm text-red-600 font-semibold">
                      {validationErrors.salarySlip}
                    </p>
                  </div>
                )}
                <label
                  className={`p-6 border-2 border-dashed rounded-2xl transition-all cursor-pointer group flex flex-col items-center justify-center text-center ${
                    validationErrors.salarySlip
                      ? "border-red-500 bg-red-50"
                      : uploadedFiles.salarySlip
                        ? "border-green-500 bg-green-50/30"
                        : "border-[#e7ebf3] bg-gray-50/50 hover:bg-gray-50 hover:border-[#000]"
                  }`}
                >
                  <input
                    id="salary-slip-input"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        handleFileUpload("salarySlip", file);
                        if (validationErrors.salarySlip) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            salarySlip: "",
                          }));
                        }
                      }
                    }}
                  />
                  <div
                    className={`size-14 sm:size-16 ${uploadedFiles.salarySlip ? "bg-green-100 text-green-600" : "bg-[#425361] text-white"} rounded-full flex items-center justify-center mb-4 transition-colors`}
                  >
                    <span className="material-symbols-outlined text-3xl">
                      {uploadedFiles.salarySlip
                        ? "check_circle"
                        : "upload_file"}
                    </span>
                  </div>
                  <h3 className="text-sm font-black text-gray-900 uppercase tracking-widest mb-2">
                    {uploadedFiles.salarySlip
                      ? "Salary Slip Uploaded"
                      : "Upload Last 3 Month Salary Slip"}
                  </h3>
                  <p className="text-xs text-gray-500 mt-2 font-medium">
                    {uploadedFiles.salarySlip
                      ? `${uploadedFiles.salarySlip.name} (${(uploadedFiles.salarySlip.size / 1024).toFixed(2)} KB)`
                      : "Click to upload or drag and drop (PDF, JPG, PNG)"}
                  </p>
                  {uploadedFiles.salarySlip && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();

                        removeUploadedFile("salarySlip");

                        const fileInput = document.getElementById(
                          "salary-slip-input",
                        ) as HTMLInputElement;

                        if (fileInput) {
                          fileInput.value = "";
                        }
                      }}
                      className="mt-3 text-sm text-red-600 hover:text-red-700 font-bold transition-colors"
                    >
                      Remove File
                    </button>
                  )}
                </label>
                {validationErrors.salarySlip && (
                  <p className="text-sm text-red-500 mt-2">
                    {validationErrors.salarySlip}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      case 7:
        return (
          <div className="space-y-4 sm:space-y-8">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: Employment Type
            </h2>
            <div className="space-y-6">
              <div className="flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3">
                <span className="material-symbols-outlined text-[#135bec] text-[20px] shrink-0">
                  info
                </span>
                <p className="text-sm font-semibold text-[#2e4150] leading-relaxed">
                  Please note: all current cleaners are subcontractors.
                </p>
              </div>
              <p className="text-base font-bold text-gray-800">
                What type of employment are you applying for?{" "}
                <span className="text-red-500">*</span>
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {Object.values(EmploymentType).map((type) => (
                  <label
                    key={type}
                    className={`flex items-center p-4 border-2 rounded-xl cursor-pointer transition-all ${
                      employmentType === type
                        ? "border-[#000] bg-blue-50/50"
                        : "border-gray-100 bg-white hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="employmentType"
                      className="size-5 text-[#135bec] focus:ring-[#000] border-gray-300"
                      checked={employmentType === type}
                      onChange={() => {
                        setEmploymentType(type);
                        if (validationErrors.employmentType) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            employmentType: "",
                          }));
                        }
                      }}
                    />
                    <span className="ml-3 text-sm font-semibold text-gray-900">
                      {type}
                    </span>
                  </label>
                ))}
              </div>
              {validationErrors.employmentType && (
                <p className="text-sm text-red-500">
                  {validationErrors.employmentType}
                </p>
              )}
              <p className="text-base font-bold text-gray-800 mt-6">
                Are you applying for Full-Time or Part-Time work?{" "}
                <span className="text-red-500">*</span>
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    id: "Full-Time",
                    icon: "schedule",
                    desc: "Typical 35-40 hours per week",
                  },
                  {
                    id: "Part-Time",
                    icon: "calendar_today",
                    desc: "Flexible or reduced hours",
                  },
                ].map((pref) => (
                  <label
                    key={pref.id}
                    className={`flex flex-col items-center p-4 sm:p-8 border-2 rounded-2xl cursor-pointer transition-all text-center gap-4 ${
                      workPreference === pref.id
                        ? "border-[#000] "
                        : "border-gray-100 bg-white hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="workPreference"
                      className="hidden"
                      checked={workPreference === pref.id}
                      onChange={() => {
                        setWorkPreference(pref.id as any);
                        if (validationErrors.workPreference) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            workPreference: "",
                          }));
                        }
                      }}
                    />
                    <div
                      className={`size-12 sm:size-14 rounded-full flex items-center justify-center transition-colors ${
                        workPreference === pref.id
                          ? "bg-[#425361] text-white"
                          : "bg-gray-100 text-gray-400"
                      }`}
                    >
                      <span className="material-symbols-outlined text-3xl">
                        {pref.icon}
                      </span>
                    </div>
                    <div>
                      <p
                        className={`text-base font-semibold font-black ${workPreference === pref.id ? "text-[#000]" : "text-gray-900"}`}
                      >
                        {pref.id}
                      </p>
                      <p className="text-[14px] text-gray-500 font-medium mt-1">
                        {pref.desc}
                      </p>
                    </div>
                  </label>
                ))}
              </div>
              {validationErrors.workPreference && (
                <p className="text-sm text-red-500">
                  {validationErrors.workPreference}
                </p>
              )}
            </div>
          </div>
        );
      case 8:
        return (
          <div className="space-y-4 sm:space-y-8">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: DBS Check
            </h2>
            <div className="space-y-8">
              <div className="space-y-4">
                <p className="text-base font-bold text-gray-800">
                  Do you currently hold a DBS certificate?{" "}
                  <span className="text-red-500">*</span>
                </p>
                {validationErrors.hasDBS && (
                  <p className="text-sm text-red-500">
                    {validationErrors.hasDBS}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-4">
                  {[
                    { val: true, label: "Yes", icon: "check_circle" },
                    { val: false, label: "No", icon: "cancel" },
                  ].map((option) => (
                    <label
                      key={option.label}
                      className={`flex items-center justify-center gap-3 p-2 sm:p-4 sm:p-6 border-2 rounded-full cursor-pointer transition-all ${
                        hasDBS === option.val
                          ? "border-[#000] bg-[#f2f6f9] text-[#000]"
                          : "border-gray-100 bg-white hover:bg-gray-50 text-gray-600"
                      }`}
                    >
                      <input
                        type="radio"
                        className="hidden"
                        checked={hasDBS === option.val}
                        onChange={() => {
                          setHasDBS(option.val);
                          if (
                            validationErrors.hasDBS ||
                            validationErrors.dbsCertificate
                          ) {
                            setValidationErrors((prev) => ({
                              ...prev,
                              hasDBS: "",
                              dbsCertificate: "",
                            }));
                          }
                        }}
                      />
                      <span className="material-symbols-outlined">
                        {option.icon}
                      </span>
                      <span className="font-black uppercase tracking-widest text-sm">
                        {option.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              {validationErrors.hasDBS && (
                <p className="text-sm text-red-500">
                  {validationErrors.hasDBS}
                </p>
              )}

              {hasDBS === true && (
                <div className="animate-in slide-in-from-top-4 duration-500 space-y-6">
                  <label
                    className={`p-4 sm:p-8 border-2 border-dashed rounded-2xl flex flex-col items-center justify-center text-center group transition-all cursor-pointer ${
                      validationErrors.dbsCertificate
                        ? "border-red-500 bg-red-50"
                        : "border-[#c7c7c7c7] bg-blue-50/30 hover:bg-blue-50/50 hover:border-[#000]"
                    }`}
                  >
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          handleFileUpload("dbsCertificate", file);
                          if (validationErrors.dbsCertificate) {
                            setValidationErrors((prev) => ({
                              ...prev,
                              dbsCertificate: "",
                            }));
                          }
                        }
                      }}
                    />
                    <div className="size-14 sm:size-16 bg-[#425361] text-white rounded-full flex items-center justify-center mb-4">
                      <span className="material-symbols-outlined text-3xl">
                        upload_file
                      </span>
                    </div>
                    <h3 className="text-sm font-black font-bold text-gray-900 uppercase tracking-widest">
                      Upload DBS Certificate
                    </h3>
                    <p className="text-xs text-gray-500 mt-2 font-medium">
                      {uploadedFiles.dbsCertificate ? (
                        <div className="flex items-center gap-2 mt-2">
                          <span className="text-xs text-gray-700 font-medium truncate max-w-[220px]">
                            {uploadedFiles.dbsCertificate.name}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();

                              removeUploadedFile("dbsCertificate");

                              const fileInput = document.getElementById(
                                "dbs-certificate-input",
                              ) as HTMLInputElement;

                              if (fileInput) {
                                fileInput.value = "";
                              }
                            }}
                            className="text-red-500 hover:text-red-700 transition-colors"
                          >
                            <span className="material-symbols-outlined text-sm">
                              close
                            </span>
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-gray-500 mt-2 font-medium">
                          Please upload a clear scan or photo of your
                          certificate.
                        </p>
                      )}
                    </p>
                    <p className="text-[14px] text-[#444] font-black mt-4 font-semibold ">
                      Authority: Disclosure and Barring Service
                    </p>
                  </label>
                  {validationErrors.dbsCertificate && (
                    <p className="text-sm text-red-500 mt-2">
                      {validationErrors.dbsCertificate}
                    </p>
                  )}
                </div>
              )}

              {hasDBS === false && (
                <div className="animate-in fade-in duration-500 space-y-2">
                  <label
                    className={`flex items-start gap-4 p-5 border-2 rounded-2xl cursor-pointer transition-all ${
                      validationErrors.dbsConsent
                        ? "border-red-500 bg-red-50"
                        : dbsConsent
                          ? "border-[#000] bg-[#f2f6f9]"
                          : "border-gray-100 bg-gray-50 hover:bg-gray-100"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="size-5 rounded mt-0.5 shrink-0"
                      checked={dbsConsent}
                      onChange={(e) => {
                        setDbsConsent(e.target.checked);
                        if (validationErrors.dbsConsent) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            dbsConsent: "",
                          }));
                        }
                      }}
                    />
                    <span className="text-sm text-gray-700 leading-relaxed">
                      <span className="font-bold text-gray-900">
                        DBS check consent{" "}
                        <span className="text-red-500">*</span>
                      </span>
                      <br />I understand that a DBS check may be required
                      depending on the cleaning requirements of the sites I am
                      assigned to, and I consent to Xpect Group carrying out a
                      DBS check if it is needed.
                    </span>
                  </label>
                  {validationErrors.dbsConsent && (
                    <p className="text-sm text-red-500">
                      {validationErrors.dbsConsent}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      case 9:
        return (
          <div className="space-y-6">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: Employment Preferences
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="flex flex-col gap-2">
                <label className="text-base font-semibold text-gray-700">
                  Availability to Start <span className="text-red-500">*</span>
                </label>
                <select
                  className={`form-select px-4 py-2 h-12 rounded-xl border bg-gray-50 focus:ring-[#135bec] text-sm font-semibold outline-none ${
                    validationErrors.availabilityToStart
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3]"
                  }`}
                  value={availabilityToStart}
                  onChange={(e) => {
                    setAvailabilityToStart(e.target.value);
                    if (validationErrors.availabilityToStart) {
                      setValidationErrors((prev) => ({
                        ...prev,
                        availabilityToStart: "",
                      }));
                    }
                  }}
                  required
                >
                  <option value="">Select Availability</option>
                  <option value="Immediate">Immediate</option>
                  <option value="1 Week Notice">1 Week Notice</option>
                  <option value="2 Weeks Notice">2 Weeks Notice</option>
                  <option value="4 Weeks Notice">4 Weeks Notice</option>
                </select>
                {validationErrors.availabilityToStart && (
                  <p className="text-sm text-red-500">
                    {validationErrors.availabilityToStart}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-base font-semibold text-gray-700">
                  Preferred Shift Pattern{" "}
                  <span className="text-red-500">*</span>
                </label>
                <select
                  className={`form-select px-4 py-2 h-12 rounded-xl border bg-gray-50 focus:ring-[#135bec] text-sm font-semibold outline-none ${
                    validationErrors.preferredShiftPattern
                      ? "border-red-500 bg-red-50"
                      : "border-[#e7ebf3]"
                  }`}
                  value={preferredShiftPattern}
                  onChange={(e) => {
                    setPreferredShiftPattern(e.target.value);
                    if (validationErrors.preferredShiftPattern) {
                      setValidationErrors((prev) => ({
                        ...prev,
                        preferredShiftPattern: "",
                      }));
                    }
                  }}
                  required
                >
                  <option value="">Select Shift Pattern</option>
                  <option value="Mornings Only">Mornings Only</option>
                  <option value="Afternoons Only">Afternoons Only</option>
                  <option value="Evenings / Weekends">
                    Evenings / Weekends
                  </option>
                  <option value="Any">Any</option>
                </select>
                {validationErrors.preferredShiftPattern && (
                  <p className="text-sm text-red-500">
                    {validationErrors.preferredShiftPattern}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      case 10:
        return (
          <EmploymentContractStep
            invitation={invitation}
            personalDetails={personalDetails}
            contractRead={contractRead}
            contractAccepted={contractAccepted}
            setContractRead={setContractRead}
            setContractAccepted={setContractAccepted}
            ethicsRead={ethicsRead}
            ethicsAccepted={ethicsAccepted}
            setEthicsRead={setEthicsRead}
            setEthicsAccepted={setEthicsAccepted}
            validationErrors={validationErrors}
            displayStep={displayStep}
            employeeSignature={employeeSignature}
            setEmployeeSignature={setEmployeeSignature}
          />
        );

      case 11:
        return (
          <div className="space-y-6 animate-in fade-in duration-700">
            <h2 className="text-l font-semibold border-b pb-4 uppercase tracking-wider text-gray-500 text-base">
              Step {displayStep}: Final Declarations
            </h2>

            <div className="bg-blue-50/30 p-4 sm:p-6 rounded-2xl border border-black-100 mb-4">
              <div className="flex items-center gap-3 mb-2">
                <span className="material-symbols-outlined text-[#34d399]">
                  verified
                </span>
                <h3 className="text-sm font-black text-[#34d399] uppercase tracking-widest">
                  Confirmation Required
                </h3>
              </div>
              <p className="text-[14px] text-gray-600 leading-relaxed">
                By submitting this application, you agree to the following
                mandatory statements. This is the final step in your
                registration process.
              </p>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3">
                {[
                  {
                    id: "accuracy",
                    text: "I confirm the information provided is accurate",
                  },
                  {
                    id: "rtw",
                    text: "I consent to Right-to-Work verification",
                  },
                  {
                    id: "approval",
                    text: "I understand employment is subject to approval",
                  },
                  {
                    id: "gdpr",
                    text: "I consent to secure storage of my data under UK GDPR",
                  },
                ].map((item) => (
                  <label
                    key={item.id}
                    className={`flex items-start gap-4 p-4 sm:p-5 border-2 rounded-2xl cursor-pointer transition-all ${
                      declarations[item.id as keyof typeof declarations]
                        ? "border-[#000] bg-blue-50/50"
                        : "border-gray-100 bg-white hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="size-4 rounded-lg text-[#34d399] focus:ring-[#135bec] mt-0.5"
                      checked={
                        declarations[item.id as keyof typeof declarations]
                      }
                      onChange={(e) =>
                        setDeclarations((prev) => ({
                          ...prev,
                          [item.id]: e.target.checked,
                        }))
                      }
                    />
                    <span
                      className={`text-base font-semibold ${
                        declarations[item.id as keyof typeof declarations]
                          ? "text-gray-900"
                          : "text-gray-600"
                      }`}
                    >
                      {item.text}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="p-4 bg-gray-50 border border-gray-100 rounded-xl mt-8 flex flex-col sm:flex-row gap-2 items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-gray-400 text-lg">
                  policy
                </span>
                <span className="text-[12px] text-gray-400 font-bold uppercase tracking-widest">
                  Authority
                </span>
              </div>
              <span className="text-[12px] text-gray-900 font-black font-bold">
                Information Commissioner's Office (ICO)
              </span>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  // Email validation helper
  const isValidEmail = (email: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  // Check step validity without updating state (for isNextDisabled)
  const checkStepValidity = (): boolean => {
    if (step === 1) {
      return !!citizenshipStatus;
    } else if (step === 2) {
      return !!(
        personalDetails.name.trim() &&
        personalDetails.email.trim() &&
        isValidEmail(personalDetails.email) &&
        personalDetails.phoneNumber.trim() &&
        personalDetails.dob &&
        personalDetails.address.trim() &&
        personalDetails.gender.trim() &&
        (passportPhoto || passportPhotoFile) &&
        (noNiNumber || isValidNiNumber(niNumber)) &&
        Object.keys(getBankDetailsErrors(bankDetails)).length === 0
      );
    } else if (step === 3 && !isBritishOrIrish) {
      return !!(
        shareCode.trim() &&
        shareCode.trim().length === 9 &&
        uploadedFiles.shareCodeScreenshot
      );
    } else if (step === 4) {
      if (!visaType) return false;
      if (visaType === "Other" && !visaOther.trim()) return false;
      return true;
    } else if (step === 5) {
      return !!(
        uniName.trim() &&
        courseName.trim() &&
        termStart &&
        termEnd &&
        new Date(termStart) < new Date(termEnd) &&
        uploadedFiles.termDatesDocument &&
        hasAgreedToHours
      );
    } else if (step === 6) {
      const hasIdentityDoc =
        uploadedFiles.passport ||
        uploadedFiles.brp ||
        uploadedFiles.residenceCard ||
        uploadedFiles.drivingLicence;
      const hasSalarySlip = !!uploadedFiles.salarySlip;
      return !!hasIdentityDoc && hasSalarySlip;
    } else if (step === 7) {
      return !!(employmentType && workPreference);
    } else if (step === 8) {
      if (hasDBS === null) return false;
      if (hasDBS === true && !uploadedFiles.dbsCertificate) return false;
      if (hasDBS === false && !dbsConsent) return false;
      return true;
    } else if (step === 9) {
      return !!(
        availabilityToStart &&
        availabilityToStart !== "Select Availability" &&
        preferredShiftPattern &&
        preferredShiftPattern !== "Any"
      );
    } else if (step === 10) {
      return !!(contractRead && contractAccepted && employeeSignature);
    } else if (step === 11) {
      return !!(
        declarations.accuracy &&
        declarations.rtw &&
        declarations.approval &&
        declarations.gdpr
      );
    }
    return true;
  };

  // Validate current step and set errors (for handleNext)
  const validateStep = (): boolean => {
    const errors: Record<string, string> = {};
    let isValid = true;

    if (step === 1) {
      if (!citizenshipStatus) {
        errors.citizenshipStatus = "Please select your citizenship status";
        isValid = false;
      }
    } else if (step === 2) {
      if (!accountDetails.username.trim()) {
        errors.username = "Username is required";
        isValid = false;
      } else if (usernameExists) {
        errors.username =
          "This username is already taken. Please choose a different username.";
        isValid = false;
      }

      if (!accountDetails.password.trim()) {
        errors.password = "Password is required";
        isValid = false;
      } else if (accountDetails.password.length < 6) {
        errors.password = "Password must be at least 6 characters";
        isValid = false;
      }

      if (!accountDetails.confirmPassword) {
        errors.confirmPassword = "Please confirm your password";
        isValid = false;
      } else if (accountDetails.password !== accountDetails.confirmPassword) {
        errors.confirmPassword = "Passwords do not match";
        isValid = false;
      }
      if (!personalDetails.name.trim()) {
        errors.name = "Full name is required";
        isValid = false;
      }
      if (!personalDetails.email.trim()) {
        errors.email = "Email address is required";
        isValid = false;
      } else if (!isValidEmail(personalDetails.email)) {
        errors.email = "Please enter a valid email address";
        isValid = false;
      }
      if (!personalDetails.phoneNumber.trim()) {
        errors.phoneNumber = "Phone number is required";
        isValid = false;
      }
      if (!personalDetails.dob) {
        errors.dob = "Date of birth is required";
        isValid = false;
      }
      if (!personalDetails.address.trim()) {
        errors.address = "Current address is required";
        isValid = false;
      }
      if (!noNiNumber) {
        if (!niNumber.trim()) {
          errors.niNumber =
            "National Insurance number is required (or tick the box if you don't have one yet)";
          isValid = false;
        } else if (!isValidNiNumber(niNumber)) {
          errors.niNumber =
            "Enter a valid National Insurance number, e.g. QQ 12 34 56 C";
          isValid = false;
        }
      }

      // UK bank details
      const bankErrors = getBankDetailsErrors(bankDetails);
      if (Object.keys(bankErrors).length > 0) {
        Object.assign(errors, bankErrors);
        isValid = false;
      }
      if (!passportPhoto && !passportPhotoFile) {
        errors.passportPhoto = "Passport size photo is required";
        isValid = false;
      }
      if (!personalDetails.gender.trim()) {
        errors.gender = "Gender is required";
        isValid = false;
      }
    } else if (step === 3 && !isBritishOrIrish) {
      if (!shareCode.trim()) {
        errors.shareCode = "Share code is required";
        isValid = false;
      } else if (shareCode.trim().length !== 9) {
        errors.shareCode = "Share code must be 9 characters";
        isValid = false;
      }
      if (!uploadedFiles.shareCodeScreenshot) {
        errors.shareCodeScreenshot = "Share code screenshot is required";
        isValid = false;
      }
    } else if (step === 4) {
      if (!visaType) {
        errors.visaType = "Please select a visa type";
        isValid = false;
      }
      if (visaType === "Other" && !visaOther.trim()) {
        errors.visaOther = "Please specify your visa type";
        isValid = false;
      }
    } else if (step === 5) {
      if (!uniName.trim()) {
        errors.uniName = "University/College name is required";
        isValid = false;
      }
      if (!courseName.trim()) {
        errors.courseName = "Course name is required";
        isValid = false;
      }
      if (!termStart) {
        errors.termStart = "Term start date is required";
        isValid = false;
      }
      if (!termEnd) {
        errors.termEnd = "Term end date is required";
        isValid = false;
      }
      if (termStart && termEnd && new Date(termStart) >= new Date(termEnd)) {
        errors.termEnd = "Term end date must be after term start date";
        isValid = false;
      }
      if (!uploadedFiles.termDatesDocument) {
        errors.termDatesDocument = "Term dates document is required";
        isValid = false;
      }
      if (!hasAgreedToHours) {
        errors.hasAgreedToHours =
          "You must agree to the working hours declaration";
        isValid = false;
      }
    } else if (step === 6) {
      const hasIdentityDoc =
        uploadedFiles.passport ||
        uploadedFiles.brp ||
        uploadedFiles.residenceCard ||
        uploadedFiles.drivingLicence;
      if (!hasIdentityDoc) {
        errors.identityProof = "Please upload at least one identity document";
        isValid = false;
      }
      if (!uploadedFiles.salarySlip) {
        errors.salarySlip = "Last 3 month salary slip is required";
        isValid = false;
      }
    } else if (step === 7) {
      if (!employmentType) {
        errors.employmentType = "Please select an employment type";
        isValid = false;
      }
      if (!workPreference) {
        errors.workPreference = "Please select Full-Time or Part-Time";
        isValid = false;
      }
    } else if (step === 8) {
      if (hasDBS === null) {
        errors.hasDBS = "Please indicate if you have a DBS certificate";
        isValid = false;
      }
      if (hasDBS === true && !uploadedFiles.dbsCertificate) {
        errors.dbsCertificate = "Please upload your DBS certificate";
        isValid = false;
      }
      if (hasDBS === false && !dbsConsent) {
        errors.dbsConsent =
          "Please confirm you understand a DBS check may be required";
        isValid = false;
      }
    } else if (step === 9) {
      if (
        !availabilityToStart ||
        availabilityToStart === "Select Availability"
      ) {
        errors.availabilityToStart = "Availability to start is required";
        isValid = false;
      }
      if (!preferredShiftPattern || preferredShiftPattern === "Any") {
        errors.preferredShiftPattern = "Preferred shift pattern is required";
        isValid = false;
      }
    } else if (step === 10) {
      // ============================================
      // EMPLOYMENT CONTRACT VALIDATION
      // ============================================

      if (!contractRead) {
        errors.contractRead =
          "Please confirm that you have read the employment contract.";
        isValid = false;
      }

      if (!contractAccepted) {
        errors.contractAccepted =
          "You must accept the employment contract before continuing.";
        isValid = false;
      }

      // ============================================
      // EMPLOYEE ETHICS VALIDATION
      // ============================================

      if (!ethicsRead) {
        errors.ethicsRead =
          "Please confirm that you have read the Employee Ethics document.";
        isValid = false;
      }

      if (!ethicsAccepted) {
        errors.ethicsAccepted =
          "You must accept the terms of the Employee Ethics document.";
        isValid = false;
      }

      // ============================================
      // SIGNATURE VALIDATION
      // ============================================

      if (!employeeSignature) {
        errors.employeeSignature =
          "Please sign the employment documents before continuing.";
        isValid = false;
      }
    } else if (step === 11) {
      // Final Declarations Validation

      if (!declarations.accuracy) {
        errors.accuracy = "You must confirm the information is accurate";
        isValid = false;
      }

      if (!declarations.rtw) {
        errors.rtw = "You must consent to Right-to-Work verification";
        isValid = false;
      }

      if (!declarations.approval) {
        errors.approval =
          "You must understand employment is subject to approval";
        isValid = false;
      }

      if (!declarations.gdpr) {
        errors.gdpr = "You must consent to secure storage of your data";
        isValid = false;
      }
    }

    setValidationErrors(errors);
    return isValid;
  };

  const isNextDisabled = () => {
    return !checkStepValidity();
  };

  const isLastStep = displayStep === totalSteps;

  // Guide video shown in "Before you continue" for the current step
  const currentVideo = getStepVideo(step);

  return (
    <div className="flex-1 flex flex-col items-center py-4 sm:py-10 px-4 animate-in fade-in zoom-in-95 duration-500">
      <div className="w-full max-w-[800px] flex flex-col gap-4 sm:gap-8">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="text-2xl sm:text-3xl font-black font-bold text-[#0d121b]">
            Join Xpect Group
          </h1>
          <p className="text-[#4c669a] font-base">
            Complete your profile to join our professional team.
          </p>
        </div>

        <div className="bg-white p-4 sm:p-6 rounded-2xl border border-[#e7ebf3] shadow-sm flex flex-col gap-4">
          <div className="flex justify-between items-center text-sm">
            <span className="font-bold text-[#34d399]">
              Onboarding Step {displayStep} of {totalSteps}
            </span>
            <span className="text-[#4c669a] font-medium">
              {Math.round((displayStep / totalSteps) * 100)}% Complete
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[#cfd7e7] overflow-hidden">
            <div
              className="h-full bg-[#34d399] transition-all duration-500 ease-out"
              style={{ width: `${(displayStep / totalSteps) * 100}%` }}
            ></div>
          </div>
        </div>

        {/* new video section */}

        <div className="bg-white p-4 sm:p-8 rounded-2xl border border-[#e7ebf3] shadow-lg min-h-[400px] flex flex-col">
          {/* Onboarding Help Video */}
          <div className="bg-[#f7f9ff] border border-[#dfe6f5] rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row items-center gap-5 mb-9">
            {/* Left Content */}
            <div className="flex-1 flex gap-4 items-start">
              <div className="w-12 h-12 rounded-full bg-[#e8efff] flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[#135bec] text-3xl">
                  description
                </span>
              </div>

              <div>
                <h3 className="text-xl font-bold text-[#0d121b]">
                  Before you continue
                </h3>
                <p className="mt-1 text-sm font-semibold text-[#135bec]">
                  {currentVideo.title}
                </p>

                <p className="mt-2 text-sm sm:text-base text-[#667085] leading-relaxed">
                  {currentVideo.description}
                </p>

                <button
                  type="button"
                  onClick={() => setShowVideoModal(true)}
                  className="mt-4 flex items-center gap-2 text-[#135bec] font-semibold "
                >
                  Why do we need this?
                  <span className="material-symbols-outlined text-xl">
                    chevron_right
                  </span>
                </button>
              </div>
            </div>

            {/* Video Thumbnail */}
            <button
              type="button"
              onClick={() => setShowVideoModal(true)}
              className="relative w-full sm:w-[270px] h-[160px] rounded-xl overflow-hidden group shrink-0"
            >
              <img
                key={currentVideo.thumbnail}
                src={currentVideo.thumbnail}
                alt={`Watch: ${currentVideo.title}`}
                loading="lazy"
                decoding="async"
                onError={(e) => {
                  // Step thumbnail missing → YouTube thumbnail → default image
                  const img = e.currentTarget;
                  if (!img.src.endsWith(currentVideo.fallbackThumbnail)) {
                    img.src = currentVideo.fallbackThumbnail;
                  } else if (!img.src.endsWith(DEFAULT_GUIDE_THUMBNAIL)) {
                    img.src = DEFAULT_GUIDE_THUMBNAIL;
                  }
                }}
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />

              {/* Dark overlay */}
              <div className="absolute inset-0 bg-black/20 group-hover:bg-black/30 transition-colors"></div>

              {/* Play Button */}
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-8 h-8 rounded-full bg-transparent flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform border-2 border-[#ffffffd9] bg-[#00000078]">
                  <span className="material-symbols-outlined text-[#fff] text-4xl">
                    play_arrow
                  </span>
                </div>
              </div>

              {/* Video label */}
              <div className="absolute bottom-3 left-3 text-white font-semibold text-sm drop-shadow">
                Watch how to complete this step
              </div>
            </button>
          </div>

          <div className="flex-1">{renderStep()}</div>
          <div className="flex justify-between mt-5 sm:mt-8 pt-4 sm:pt-8 border-t">
            <button
              onClick={handleBack}
              disabled={isSubmitting}
              className="px-[30px] py-[15px] rounded-full h-10 border border-[#e7ebf3] font-bold text-sm hover:bg-gray-50 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {currentStepIndex === 0 ? "Cancel" : "Back"}
            </button>
            {/* <button
              disabled={isNextDisabled() || isSubmitting}
              onClick={handleNext}
              className={`px-[30px] py-[15px] h-10 rounded-full bg-[#2e4150]/90 text-white font-semibold text-sm sm:text-base cursor-pointer hover:bg-[#2e4150] transition-all flex items-center gap-2 ${
                isNextDisabled() || isSubmitting
                  ? "opacity-50 cursor-not-allowed"
                  : ""
              }`}
            >
              {isSubmitting ? (
                <>
                  <span className="material-symbols-outlined text-lg animate-spin">
                    hourglass_empty
                  </span>
                  Submitting...
                </>
              ) : (
                <>
                  {isLastStep ? "Submit" : "Next Step"}
                  <span className="material-symbols-outlined text-lg">
                    {isLastStep ? "send" : "arrow_forward"}
                  </span>
                </>
              )}
            </button> */}

            <button
              onClick={handleNext}
              disabled={isNextLoading || isSubmitting}
              className={`h-12 px-6 rounded-xl text-white font-semibold transition-all ${
                isNextLoading || isSubmitting
                  ? "bg-gray-400 cursor-not-allowed"
                  : "bg-[#000] hover:bg-[#222]"
              }`}
            >
              {isNextLoading ? (
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined animate-spin text-sm">
                    progress_activity
                  </span>
                  Processing...
                </div>
              ) : currentStepIndex === totalSteps - 1 ? (
                "Submit Application"
              ) : (
                "Next"
              )}
            </button>
          </div>
        </div>
      </div>
      {/* Video Modal */}
      {showVideoModal && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowVideoModal(false)}
        >
          <div
            className="relative w-full max-w-4xl bg-black rounded-2xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              type="button"
              onClick={() => setShowVideoModal(false)}
              className="absolute top-[-15px] right-[-15px] bg-white text-black z-10 w-8 h-8 rounded-full flex items-center justify-center transition"
              aria-label="Close video"
            >
              <span className="material-symbols-outlined">close</span>
            </button>

            {/* Video */}
            <iframe
              className="w-full aspect-video rounded-xl"
              src={`${currentVideo.videoUrl}?autoplay=1`}
              title={currentVideo.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default OnboardingFlow;

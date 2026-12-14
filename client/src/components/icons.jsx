/* eslint-disable react/only-export-components -- icon factory + components in one module */
// Custom TrailDeck icon set: simple geometric stroke marks drawn for this
// product (24px grid, rounded caps). Deliberately not the Lucide/Feather
// path set. Every icon accepts className + size like the previous set did.

function createIcon(children) {
  return function TrailDeckIcon({ size = 24, className, ...props }) {
    return (
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
        focusable="false"
        {...props}
      >
        {children}
      </svg>
    );
  };
}

export const AlertTriangle = createIcon(
  <>
    <path d="M12 4 L21 20 H3 Z" />
    <path d="M12 10 V14" />
    <circle cx="12" cy="17" r="0.6" fill="currentColor" stroke="none" />
  </>
);
export const ArrowLeft = createIcon(<><path d="M20 12 H4" /><path d="M10 6 L4 12 L10 18" /></>);
export const ArrowRight = createIcon(<><path d="M4 12 H20" /><path d="M14 6 L20 12 L14 18" /></>);
export const ArrowUpRight = createIcon(<><path d="M6 18 L18 6" /><path d="M9 6 H18 V15" /></>);
export const Briefcase = createIcon(
  <>
    <rect x="3" y="8" width="18" height="12" rx="2.5" />
    <path d="M9 8 V6.5 A2.5 2.5 0 0 1 11.5 4 H12.5 A2.5 2.5 0 0 1 15 6.5 V8" />
    <path d="M3 13.5 H21" />
    <path d="M10.5 13.5 H13.5" />
  </>
);
export const Building2 = createIcon(
  <>
    <rect x="5" y="3.5" width="10" height="17" rx="1" />
    <path d="M15 9.5 H19 V20.5 H15" />
    <path d="M8.5 7.5 H11.5 M8.5 11 H11.5 M8.5 14.5 H11.5 M17 13 H17.8 M17 16.5 H17.8" />
  </>
);
export const CalendarDays = createIcon(
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 9.5 H20.5 M8 3.5 V6.5 M16 3.5 V6.5" />
    <path d="M7.5 13 H7.6 M11 13 H11.1 M14.5 13 H14.6 M7.5 16.5 H7.6 M11 16.5 H11.1" />
  </>
);
export const CalendarPlus = createIcon(
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 9.5 H20.5 M8 3.5 V6.5 M16 3.5 V6.5 M12 12.5 V17 M9.8 14.8 H14.2" />
  </>
);
export const Check = createIcon(<path d="M4.5 12.5 L9.5 17.5 L19.5 6.5" />);
export const CheckCircle2 = createIcon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M8.5 12.3 L11 14.8 L15.8 9.6" />
  </>
);
export const ChevronDown = createIcon(<path d="M5.5 9.5 L12 16 L18.5 9.5" />);
export const ClipboardList = createIcon(
  <>
    <rect x="5.5" y="4.5" width="13" height="16.5" rx="2" />
    <path d="M9.5 4.5 H14.5 V7 H9.5 Z" />
    <path d="M8.5 12 H15.5 M8.5 15.5 H13" />
  </>
);
export const Compass = createIcon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M15.5 8.5 L13.4 13.4 L8.5 15.5 L10.6 10.6 Z" />
  </>
);
export const Copy = createIcon(
  <>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5.5 15 H5 A1.5 1.5 0 0 1 3.5 13.5 V5 A1.5 1.5 0 0 1 5 3.5 H13.5 A1.5 1.5 0 0 1 15 5 V5.5" />
  </>
);
export const Download = createIcon(
  <>
    <path d="M12 4 V14" />
    <path d="M7 10 L12 15 L17 10" />
    <path d="M4.5 19.5 H19.5" />
  </>
);
export const EyeOff = createIcon(
  <>
    <path d="M3 12 C5.5 7.5 8.5 5.5 12 5.5 C15.5 5.5 18.5 7.5 21 12 C18.5 16.5 15.5 18.5 12 18.5 C10.2 18.5 8.6 18 7.2 17" />
    <path d="M4 4 L20 20" />
  </>
);
export const FileSearch = createIcon(
  <>
    <path d="M6 3.5 H15 L19 7.5 V20.5 H6 Z" />
    <path d="M15 3.5 V7.5 H19" />
    <circle cx="11.5" cy="13" r="2.6" />
    <path d="M13.4 14.9 L16 17.5" />
  </>
);
export const FileText = createIcon(
  <>
    <path d="M6 3.5 H15 L19 7.5 V20.5 H6 Z" />
    <path d="M15 3.5 V7.5 H19" />
    <path d="M9 12 H16 M9 15.5 H14" />
  </>
);
export const Gavel = createIcon(
  <>
    <rect x="11" y="3" width="8.5" height="5" rx="1" transform="rotate(45 15.25 5.5)" />
    <path d="M12.5 13 L20 20.5" />
    <path d="M3.5 20.5 H11" />
  </>
);
export const LayoutDashboard = createIcon(
  <>
    <rect x="4" y="4" width="7" height="10" rx="1.5" />
    <rect x="13.5" y="4" width="6.5" height="6" rx="1.5" />
    <rect x="13.5" y="12.5" width="6.5" height="7.5" rx="1.5" />
    <rect x="4" y="16" width="7" height="4" rx="1.5" />
  </>
);
export const Link2 = createIcon(
  <>
    <rect x="8.5" y="8.5" width="10" height="7" rx="3.5" transform="rotate(-45 13.5 12)" />
    <path d="M7 15.5 A3.5 3.5 0 0 1 5.5 11 L9 7.5" />
  </>
);
export const LockKeyhole = createIcon(
  <>
    <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
    <path d="M8.5 10.5 V8 A3.5 3.5 0 0 1 15.5 8 V10.5" />
    <circle cx="12" cy="14.8" r="1.4" />
    <path d="M12 15.8 V17.6" />
  </>
);
export const LogOut = createIcon(
  <>
    <path d="M14 4 H6.5 A1.5 1.5 0 0 0 5 5.5 V18.5 A1.5 1.5 0 0 0 6.5 20 H14" />
    <path d="M10 12 H20.5 M17 8.5 L20.5 12 L17 15.5" />
  </>
);
export const Mail = createIcon(
  <>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
    <path d="M4.5 7.5 L12 13 L19.5 7.5" />
  </>
);
export const MailPlus = createIcon(
  <>
    <rect x="3" y="5.5" width="15" height="13" rx="2" />
    <path d="M4 7.5 L10.5 12.5 L17 7.5" />
    <path d="M19.5 18.5 V23 M17.2 20.8 H21.8" />
  </>
);
export const MessageCircleQuestion = createIcon(
  <>
    <path d="M12 4 C7 4 3.5 7.2 3.5 11.5 C3.5 13.7 4.5 15.6 6.2 17 L5.5 20.5 L9 18.8 C10 19.2 11 19.4 12 19.4 C17 19.4 20.5 16.2 20.5 11.9 C20.5 7.6 17 4 12 4 Z" />
    <path d="M9.8 10.2 A2.4 2.4 0 1 1 12 13.2 V14.2" />
    <circle cx="12" cy="16.4" r="0.6" fill="currentColor" stroke="none" />
  </>
);
export const Pencil = createIcon(
  <>
    <path d="M4.5 19.5 L5.2 16.2 L15.8 5.6 A2 2 0 0 1 18.6 8.4 L8 19 Z" />
    <path d="M14 7.5 L16.5 10" />
  </>
);
export const Phone = createIcon(
  <path d="M6.8 3.5 H9 L10.3 8 L7.9 9.7 A12.5 12.5 0 0 0 14.3 16.1 L16 13.7 L20.5 15 V17.2 A1.8 1.8 0 0 1 18.5 19 C10.6 18.4 5.6 13.4 5 5.5 A1.8 1.8 0 0 1 6.8 3.5 Z" />
);
export const Plus = createIcon(<><path d="M12 5 V19" /><path d="M5 12 H19" /></>);
export const Printer = createIcon(
  <>
    <path d="M7 8 V4 H17 V8" />
    <rect x="4" y="8" width="16" height="8" rx="1.5" />
    <rect x="7" y="13.5" width="10" height="6.5" rx="1" />
  </>
);
export const RefreshCw = createIcon(
  <>
    <path d="M19.5 12 A7.5 7.5 0 1 1 17.8 6.8" />
    <path d="M20 4 V8.5 H15.5" />
  </>
);
export const Scale = createIcon(
  <>
    <path d="M12 3.5 V20 M8.5 20.5 H15.5" />
    <path d="M12 6.5 H5.5 M12 6.5 H18.5" />
    <path d="M5.5 6.5 L3 12 H8 Z M18.5 6.5 L16 12 H21 Z" />
    <circle cx="12" cy="5" r="1.3" />
  </>
);
export const Search = createIcon(
  <>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M15.8 15.8 L20.5 20.5" />
  </>
);
export const Send = createIcon(
  <>
    <path d="M20.5 3.5 L10.8 13.2" />
    <path d="M20.5 3.5 L14 20.5 L10.8 13.2 L3.5 10 Z" />
  </>
);
export const ShieldCheck = createIcon(
  <>
    <path d="M12 3.5 L19 6 V11 C19 16 15.8 19.2 12 20.5 C8.2 19.2 5 16 5 11 V6 Z" />
    <path d="M8.8 11.8 L11.2 14.2 L15.4 9.4" />
  </>
);
export const Sparkles = createIcon(
  <>
    <path d="M12 4 L13.6 9.4 L19 11 L13.6 12.6 L12 18 L10.4 12.6 L5 11 L10.4 9.4 Z" />
    <path d="M18.6 15.2 L19.2 17 L21 17.6 L19.2 18.2 L18.6 20 L18 18.2 L16.2 17.6 L18 17 Z" />
  </>
);
export const Trash2 = createIcon(
  <>
    <path d="M4.5 6.5 H19.5 M9.5 6.5 V4.5 H14.5 V6.5 M6.5 6.5 L7.4 20 H16.6 L17.5 6.5" />
    <path d="M10 10.5 V16 M14 10.5 V16" />
  </>
);
export const Upload = createIcon(
  <>
    <path d="M12 15 V4.5" />
    <path d="M7 9.5 L12 4.5 L17 9.5" />
    <path d="M4.5 19.5 H19.5" />
  </>
);
export const Users = createIcon(
  <>
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3.5 19.5 C4.2 15.8 6.3 14 9 14 C11.7 14 13.8 15.8 14.5 19.5" />
    <circle cx="16.8" cy="9.5" r="2.6" />
    <path d="M15.8 14.3 C18 14.6 19.5 16.1 20 19.5" />
  </>
);
export const X = createIcon(<><path d="M6 6 L18 18" /><path d="M18 6 L6 18" /></>);
export const RotateCcw = createIcon(
  <>
    <path d="M4.5 12 A7.5 7.5 0 1 1 6.2 17.2" />
    <path d="M4 20 V15.5 H8.5" />
  </>
);
export const Inbox = createIcon(
  <>
    <path d="M3.5 13.5 L6 5.5 H18 L20.5 13.5 V18.5 A1.5 1.5 0 0 1 19 20 H5 A1.5 1.5 0 0 1 3.5 18.5 Z" />
    <path d="M3.5 13.5 H9 L10.5 15.5 H13.5 L15 13.5 H20.5" />
  </>
);

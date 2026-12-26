// Line icons on a 24 × 24 grid, drawn in the text colour.
const PATHS = {
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  play: "M7 5l12 7-12 7Z",
  stop: "M7 7h10v10H7Z",
  menu: "M4 7h16M4 12h16M4 17h16",
  larger: "M14 5h5v5M19 5l-6 6M10 19H5v-5M5 19l6-6",
  more: "M12 6h.01M12 12h.01M12 18h.01",
  chevron: "M9 6l6 6-6 6",
  history: "M4 12a8 8 0 1 0 2.4-5.7L4 8.5M4 4v4.5h4.5M12 8v4.5l3 2",
  save: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14",
  copy: "M9 9h10v11H9ZM5 15V4h10",
  table: "M4 5h16v14H4ZM4 10h16M10 10v9",
  file: "M6 3h8l4 4v14H6ZM14 3v4h4",
  help: "M9.5 9a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.1.9-1.1 1.7M12 16.5h.01M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Z",
  gear: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-2.5a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4Z",
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d={PATHS[name]}
        fill={name === "play" || name === "stop" ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const STAGE_PATHS = Object.freeze({
  body: "M10 4c-2 4 0 7-3 9-4 3-4 9 0 13 3 3 13 3 17 0 4-4 4-10 0-13-3-2-1-5-3-9l-4 5h-3z",
  neck: "M12 3h8l-2 25h-4zM13 10h6M13 16h6M14 22h4",
  headstock: "M13 28V16C7 11 10 5 18 3c6 2 6 8 1 12v13M10 8H6M24 8h3M9 15H5M23 15h4",
  frets: "M9 3h14v26H9zM9 8h14M9 13h14M9 18h14M9 23h14M14 4v24M18 4v24",
  pickup: "M5 7h22v7H5zM5 19h22v7H5zM9 10h1m4 0h1m4 0h1M9 22h1m4 0h1m4 0h1",
  electronics: "M5 8h8v8h8v8h6M5 23h8v-7m8-8h6M3 8h4M3 23h4M25 8h4M25 24h4",
  potentiometer: "M10 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm12 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM10 18a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm12 0a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  jack: "M4 28l14-14m-2-2 4-4 4 4-4 4m-3-7 5-5 6 6-5 5M8 24l-2-2",
  bridge: "M4 11h24v11H4zM8 11v11m4-11v11m4-11v11m4-11v11m4-11v11M6 25h20",
});

export default function GuitarPartIcon({ category, className }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      focusable="false"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={STAGE_PATHS[category] ?? STAGE_PATHS.body} />
    </svg>
  );
}

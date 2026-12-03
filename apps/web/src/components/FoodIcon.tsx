const paths = {
  serve: "M3 17h18M5 14a7 7 0 0 1 14 0H5Zm7-7V5m-1.5 0h3",
  pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  bag: "M5 8h14l1 13H4L5 8Zm4 1V6a3 3 0 0 1 6 0v3",
  orders: "M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6",
  user: "M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  down: "m7 10 5 5 5-5",
  close: "m6 6 12 12M18 6 6 18",
  utensils: "M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 21V3c-4 2-5 8-4 10h4",
};

export function FoodIcon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

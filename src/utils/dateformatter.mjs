import { getIstParts } from "./httpHelpers.mjs";

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function getOrdinal(n) {
  if (n > 3 && n < 21) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

export function formatDate(dateString) {
  if (!dateString) return "";
  const parts = getIstParts(dateString);
  if (!parts) return "";
  return `${getOrdinal(parts.day)} ${MONTH_NAMES[parts.month]} ${parts.year}`;
}

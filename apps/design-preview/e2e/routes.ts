import { ids } from "./helpers";

/** כל מסכי האפליקציה, עם מזהים מהטיול לדוגמה. */
const T = ids.tripId;
export const ROUTES = [
  "/", `/activities/${ids.act}`, "/backup", `/bookings/${ids.bookingFlight}`, `/bookings/${ids.bookingTransport}`, "/bookings/new", "/bookings",
  "/currencies", "/documents", "/emergency", "/expenses", "/flights", "/help", "/login", "/map", `/map/place/${ids.stop}`, "/more", "/nearby",
  "/notifications", "/packing", "/planner", "/privacy", "/accessibility", "/profile", "/register", "/forgot-password", "/reset-password", "/rental", "/route", "/route/reorder", "/search", "/settings",
  "/stats", "/terms", "/tracker", "/transport", `/trips/${T}/companions`, `/trips/${T}`, `/trips/${T}/plan/add`, `/trips/${T}/plan`,
  `/trips/${T}/report`, "/trips/new", "/trips", "/wallet/add", `/wallet/cards/${ids.card}`, "/wallet/cards", "/wallet/convert", "/wallet/currency/EUR",
  "/wallet/deposit/new", "/wallet/deposits", "/wallet/expense/batch", "/wallet/expense/new", "/wallet/expense/scan", "/wallet/history", "/wallet", "/wallet/reports", "/weather", "/shared/test-token-0000",
];

'use client';
// Which console a live-scoring page runs in. The admin console reaches every
// class; the organiser console only the organiser's own shows, and an
// organiser's sign-off goes to Results review instead of straight into results.
import { createContext, useContext } from 'react';

export const ADMIN_CONSOLE = { api: '/admin/live', href: '/admin/live', eventsPath: '/admin/events', organizer: false, showHref: null };
// showHref: the show workspace a class belongs to (organiser console only).
export const ORGANIZER_CONSOLE = {
  api: '/organizer/live', href: '/organizer/live', eventsPath: '/organizer/live/shows', organizer: true,
  showHref: (eventId, tab) => `/organizer/shows/${eventId}${tab ? `?tab=${tab}` : ''}`,
};

const LiveConsole = createContext(ADMIN_CONSOLE);
export const LiveConsoleProvider = LiveConsole.Provider;
export const useLiveConsole = () => useContext(LiveConsole);

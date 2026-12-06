// Name for the organizers/sponsors row made when an application is
// approved: the organization or brand from the subject the register form
// writes ("Sponsor application — Brand"), else the applicant's own name.
const SUBJECT_RE = /^(?:organizer|sponsor) application\s+[—-]\s+(.+)$/i;

function applicationOrgName(correction, user) {
  const m = SUBJECT_RE.exec(String(correction?.subject || '').trim());
  const fromSubject = m && m[1].trim();
  if (fromSubject && fromSubject.toLowerCase() !== 'applicant') return fromSubject.slice(0, 120);
  return correction?.name || user?.name || '';
}

module.exports = { applicationOrgName };

// components/dashboard/ReferralCaution.js
// PURE PRESENTATIONAL. Shown wherever a REFERRED applicant appears in the receiving realtor's
// views: who referred them, when the applicant approved, and that no document check came with
// them. A note from the referring realtor and that realtor's document read are never read here,
// even where an older row still holds them (lib/referrals.js).
import { C, R } from '../theme';
import { useProvince } from './RealtorClock';
import { formatListingDate, LONG_DATE } from '../../lib/dates';

const dateLong = (iso, province) => formatListingDate(iso, province, LONG_DATE) || 'not set';

export default function ReferralCaution({ meta, compact = false }) {
  const province = useProvince();
  if (!meta) return null;
  return (
    <div style={{ marginTop: compact ? 8 : 12, padding: compact ? '8px 12px' : '10px 14px', background: C.paperDeep, border: `1px solid ${C.rule}`, borderLeft: `3px solid ${C.ink}`, borderRadius: R.ctrl, fontSize: 'var(--t-body-2)', color: C.inkSoft, lineHeight: 1.55 }}>
      <div style={{ color: C.ink, fontWeight: 700, textWrap: 'balance' }}>Referred by {meta.fromName || 'another realtor'}{meta.fromBrokerage ? `, ${meta.fromBrokerage}` : ''}.{meta.approvedAt ? ` The applicant approved on ${dateLong(meta.approvedAt, province)}.` : ''}</div>
      <div style={{ marginTop: 'var(--s-1)', textWrap: 'balance' }}>No document check was shared. Request documents as you would for any applicant.</div>
    </div>
  );
}

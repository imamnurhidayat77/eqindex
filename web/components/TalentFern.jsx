import { talentText } from '../lib/talent';
import FernIcon from './FernIcon';
import FernTip from './FernTip';

// Coloured fern for an ESNZ squad member, with its squad card on hover,
// keyboard focus or tap.
export default function TalentFern({ level, season, size = 18 }) {
  if (!level) return null;
  return (
    <FernTip level={level} label={`${level.fern}: ${talentText(level, season)}`} season={season?.label}>
      <FernIcon level={level} size={size} />
    </FernTip>
  );
}

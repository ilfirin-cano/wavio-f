import NumberRow from "@/components/recommender/NumberRow";
import { moveShare } from "@/services/recommender/shares";
import type { SourceShares, WaveOption } from "@/services/recommender/types";

const SHARE_STEP = 5;

export default function SourceSharesRows({
  sources,
  shares,
  disabled,
  inSheet,
  onChange,
}: {
  sources: WaveOption[];
  shares: SourceShares;
  disabled?: boolean;
  inSheet?: boolean;
  onChange: (shares: SourceShares) => void;
}) {
  return sources.map(({ id, title }) => (
    <NumberRow
      key={id}
      testID={`source-${id}`}
      label={title}
      value={shares[id] ?? 0}
      step={SHARE_STEP}
      isPercent
      disabled={disabled}
      inSheet={inSheet}
      onChange={(share) => onChange(moveShare(shares, id, share))}
    />
  ));
}

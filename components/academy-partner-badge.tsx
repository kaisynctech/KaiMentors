import Image from "next/image";
import { brokerLabel } from "@/lib/broker-label";

/**
 * "Partnered with …" for the academy's own broker. Shows the XM logo only for
 * an XM academy, the broker's name for another single broker, and nothing
 * when the academy has no broker (or several).
 */
export function AcademyPartnerBadge({
  brokerNames,
  className,
}: {
  brokerNames: ReadonlyArray<string | null | undefined>;
  className?: string;
}) {
  const label = brokerLabel(brokerNames);
  if (!label || label === "your broker") return null;
  const isXm = /xm/i.test(label);
  return (
    <div className={className}>
      {isXm ? (
        <Image alt={label} height={18} src="/images/xm-global-logo.svg" unoptimized width={60} />
      ) : null}
      <span>Partnered with {label}</span>
    </div>
  );
}

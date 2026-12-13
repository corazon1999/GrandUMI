import { assetSrc } from "@/lib/sprite";
import { DON_NAMES } from "./donLineup";
import styles from "./DonFace.module.css";

/** 只有白名单内的款式可渲染，存档中的字符串永远不会直接作为图片地址。 */
export default function DonFace({ id, sideways }: { id: string; sideways?: boolean }) {
  if (!/^\d$/.test(id)) return null;
  return (
    <span className={styles.frame} data-sideways={sideways || undefined} data-don-art={id}
      role="img" aria-label={DON_NAMES[Number(id)]}>
      <span className={styles.face}>
        <b>DON!!</b>
        <span>己方回合　+1000</span>
        {id === "0" && <img src={assetSrc("/deck-builder/don-1.webp")} alt="" draggable={false}
          onError={e => { e.currentTarget.hidden = true; }} />}
      </span>
    </span>
  );
}

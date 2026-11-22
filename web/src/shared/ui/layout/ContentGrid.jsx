import { createElement } from "react";
import styles from "./ContentGrid.module.css";
import {
  getVariantClass,
  mergeClasses,
  resolveElementType,
} from "./layoutUtils.js";

const variantClasses = Object.freeze({
  default: null,
  split: styles.split,
});

const gapClasses = Object.freeze({
  1: styles.gap1,
  2: styles.gap2,
  3: styles.gap3,
  4: styles.gap4,
  6: styles.gap6,
  8: styles.gap8,
  12: styles.gap12,
  16: styles.gap16,
});

const alignClasses = Object.freeze({
  start: styles.alignStart,
  center: styles.alignCenter,
  end: styles.alignEnd,
  stretch: styles.alignStretch,
  baseline: styles.alignBaseline,
});

const justifyClasses = Object.freeze({
  start: styles.justifyStart,
  center: styles.justifyCenter,
  end: styles.justifyEnd,
  between: styles.justifyBetween,
  around: styles.justifyAround,
  evenly: styles.justifyEvenly,
});

export default function ContentGrid({
  as,
  variant = "default",
  gap,
  align,
  justify,
  className,
  children,
  ...restProps
}) {
  const elementType = resolveElementType(as, "div", "ContentGrid");

  return createElement(
    elementType,
    {
      ...restProps,
      className: mergeClasses(
        styles.grid,
        getVariantClass(variantClasses, variant),
        getVariantClass(gapClasses, gap),
        getVariantClass(alignClasses, align),
        getVariantClass(justifyClasses, justify),
        className,
      ),
    },
    children,
  );
}

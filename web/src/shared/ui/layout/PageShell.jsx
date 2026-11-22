import { createElement } from "react";
import styles from "./PageShell.module.css";
import { mergeClasses, resolveElementType } from "./layoutUtils.js";

export default function PageShell({
  as,
  className,
  children,
  ...restProps
}) {
  const elementType = resolveElementType(as, "main", "PageShell");

  return createElement(
    elementType,
    {
      ...restProps,
      ...(elementType === "main"
        ? { id: restProps.id ?? "main-content", tabIndex: restProps.tabIndex ?? -1 }
        : {}),
      className: mergeClasses("page-shell", styles.root, className),
    },
    children,
  );
}

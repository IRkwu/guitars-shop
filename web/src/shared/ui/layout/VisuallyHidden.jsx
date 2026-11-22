import { createElement } from "react";
import { mergeClasses, resolveElementType } from "./layoutUtils.js";

export default function VisuallyHidden({
  as,
  className,
  children,
  ...restProps
}) {
  const elementType = resolveElementType(as, "span", "VisuallyHidden");

  return createElement(
    elementType,
    {
      ...restProps,
      className: mergeClasses("sr-only", className),
    },
    children,
  );
}

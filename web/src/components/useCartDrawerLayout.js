import { useLayoutEffect } from "react";

export default function useCartDrawerLayout(open, hasItems) {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const panel = document.getElementById("cart-dialog");
    if (!panel) return undefined;
    const fixed = [...panel.querySelectorAll(":scope > [data-cart-fixed]")];
    const number = (value) => Number.parseFloat(value) || 0;
    const measure = () => {
      const style = getComputedStyle(panel);
      const occupied = fixed.reduce((height, node) => {
        const nodeStyle = getComputedStyle(node);
        return height + node.getBoundingClientRect().height +
          number(nodeStyle.marginTop) + number(nodeStyle.marginBottom);
      }, number(style.paddingTop) + number(style.paddingBottom));
      const control = number(style.getPropertyValue("--control-min-block")) *
        (style.getPropertyValue("--control-min-block").includes("rem")
          ? number(getComputedStyle(document.documentElement).fontSize) : 1);
      panel.classList.toggle("cart-modal--content-scroll", occupied + control > panel.clientHeight);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    fixed.forEach((node) => observer.observe(node));
    measure();
    return () => { observer.disconnect(); panel.classList.remove("cart-modal--content-scroll"); };
  }, [hasItems, open]);
}

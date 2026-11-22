import {
  Activity,
  Fragment,
  Profiler,
  StrictMode,
  Suspense,
  createContext,
  forwardRef,
  lazy,
  memo,
} from "react";

const REACT_BUILT_IN_ELEMENT_TYPES = new Set([
  Fragment,
  Profiler,
  StrictMode,
  Suspense,
  Activity,
]);

const NO_DATA_PROPERTY = Symbol("layout-utils-no-data-property");

const readOwnDataProperty = (value, propertyName) => {
  if (
    value === null ||
    (typeof value !== "object" && typeof value !== "function")
  ) {
    return NO_DATA_PROPERTY;
  }

  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, propertyName);
    if (
      !descriptor ||
      !Object.prototype.hasOwnProperty.call(descriptor, "value")
    ) {
      return NO_DATA_PROPERTY;
    }
    const directValue = value[propertyName];
    return Object.is(directValue, descriptor.value)
      ? descriptor.value
      : NO_DATA_PROPERTY;
  } catch {
    return NO_DATA_PROPERTY;
  }
};

const getReactWrapperTag = (value) =>
  readOwnDataProperty(value, "$$typeof");

const probeComponent = () => null;
const probeContext = createContext(null);

const REACT_WRAPPER_TYPES = Object.freeze({
  memo: getReactWrapperTag(memo(probeComponent)),
  forwardRef: getReactWrapperTag(forwardRef(() => null)),
  lazy: getReactWrapperTag(
    lazy(() => Promise.resolve({ default: probeComponent })),
  ),
  context: getReactWrapperTag(probeContext),
  consumer: getReactWrapperTag(probeContext.Consumer),
});

export function mergeClasses(...classNames) {
  return classNames.filter(Boolean).join(" ");
}

export function getVariantClass(classes, value) {
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    classes === null ||
    (typeof classes !== "object" && typeof classes !== "function")
  ) {
    return null;
  }

  return Object.prototype.hasOwnProperty.call(classes, value)
    ? classes[value]
    : null;
}

const isValidContextConsumer = (value, context) =>
  readOwnDataProperty(value, "$$typeof") === REACT_WRAPPER_TYPES.consumer &&
  readOwnDataProperty(value, "_context") === context;

const isValidContext = (value, seen) => {
  if (seen.has(value)) return false;
  seen.add(value);

  const provider = readOwnDataProperty(value, "Provider");
  const consumer = readOwnDataProperty(value, "Consumer");

  return (
    provider === value &&
    consumer !== NO_DATA_PROPERTY &&
    consumer !== null &&
    typeof consumer === "object" &&
    isValidContextConsumer(consumer, value)
  );
};

const isValidMemo = (value, seen) => {
  if (seen.has(value)) return false;
  seen.add(value);

  const nestedType = readOwnDataProperty(value, "type");
  const compare = readOwnDataProperty(value, "compare");

  return (
    nestedType !== NO_DATA_PROPERTY &&
    compare !== NO_DATA_PROPERTY &&
    (compare === null || typeof compare === "function") &&
    isValidReactElementType(nestedType, seen)
  );
};

const isValidForwardRef = (value, seen) => {
  if (seen.has(value)) return false;
  seen.add(value);

  const render = readOwnDataProperty(value, "render");
  return render !== NO_DATA_PROPERTY && typeof render === "function";
};

const isValidLazy = (value, seen) => {
  if (seen.has(value)) return false;
  seen.add(value);

  const payload = readOwnDataProperty(value, "_payload");
  const init = readOwnDataProperty(value, "_init");

  if (
    payload === NO_DATA_PROPERTY ||
    payload === null ||
    typeof payload !== "object" ||
    init === NO_DATA_PROPERTY ||
    typeof init !== "function"
  ) {
    return false;
  }

  const status = readOwnDataProperty(payload, "_status");
  const result = readOwnDataProperty(payload, "_result");

  return (
    status !== NO_DATA_PROPERTY &&
    typeof status === "number" &&
    result !== NO_DATA_PROPERTY
  );
};

const isValidContextConsumerType = (value, seen) => {
  if (seen.has(value)) return false;
  seen.add(value);

  const context = readOwnDataProperty(value, "_context");
  return (
    context !== NO_DATA_PROPERTY &&
    context !== null &&
    typeof context === "object" &&
    isValidContext(context, seen)
  );
};

export function isValidReactElementType(value, seen = new WeakSet()) {
  if (typeof value === "string" || typeof value === "function") return true;
  if (typeof value === "symbol") {
    return REACT_BUILT_IN_ELEMENT_TYPES.has(value);
  }
  if (value === null || typeof value !== "object" || seen.has(value)) {
    return false;
  }

  const tag = readOwnDataProperty(value, "$$typeof");

  if (tag === REACT_WRAPPER_TYPES.memo) return isValidMemo(value, seen);
  if (tag === REACT_WRAPPER_TYPES.forwardRef) {
    return isValidForwardRef(value, seen);
  }
  if (tag === REACT_WRAPPER_TYPES.lazy) return isValidLazy(value, seen);
  if (tag === REACT_WRAPPER_TYPES.context) return isValidContext(value, seen);
  if (tag === REACT_WRAPPER_TYPES.consumer) {
    return isValidContextConsumerType(value, seen);
  }
  return false;
}

export function resolveElementType(value, defaultType, primitiveName) {
  if (value === undefined || value === null) return defaultType;
  if (isValidReactElementType(value)) return value;

  throw new TypeError(
    `${primitiveName} received an invalid "as" prop. Expected a valid React element type.`,
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { routeBuilders } from "../../../app/routes.js";
import { useAuth } from "../../auth/hooks/useAuth.js";
import {
  getFieldErrors,
  getFormErrorMessage,
  toCamelFieldErrors,
} from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import FormErrorSummary from "../../../shared/ui/forms/FormErrorSummary.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import PaginationControls from "../../../shared/ui/data/PaginationControls.jsx";
import { formatDate } from "../../../utils/common.js";
import { ReviewCharacterCount, ReviewFormFields } from "./ReviewFormFields.jsx";
import {
  createReview,
  getPublicReviews,
  getReviewEligibility,
} from "../api/reviewsApi.js";
import "../styles/reviews.css";

const PAGE_SIZE = 6;
const REVIEW_COMMENT_PREVIEW_LINES = 4;
const FIELD_LABELS = Object.freeze({
  rating: "la calificación",
  comment: "el comentario",
});

function PublicReviewComment({ reviewId, comment }) {
  const commentId = `public-review-comment-${reviewId}`;
  const commentRef = useRef(null);
  const [isOverflowing, setIsOverflowing] = useState(null);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    const element = commentRef.current;
    if (!element) return undefined;

    let frame = 0;
    const measureOverflow = () => {
      if (frame) window.cancelAnimationFrame(frame);

      const measure = () => {
        if (!element.isConnected) return;

        element.dataset.measuring = "true";
        const lineHeight = Number.parseFloat(window.getComputedStyle(element).lineHeight);
        const overflowing = Number.isFinite(lineHeight)
          && element.scrollHeight > lineHeight * REVIEW_COMMENT_PREVIEW_LINES + 1;
        delete element.dataset.measuring;

        setIsOverflowing(overflowing);
        if (!overflowing) setIsExpanded(false);
      };

      if (typeof window.requestAnimationFrame === "function") {
        frame = window.requestAnimationFrame(measure);
      } else {
        measure();
      }
    };

    measureOverflow();
    const observedElement = element.parentElement || element;
    const resizeObserver = typeof ResizeObserver === "function"
      ? new ResizeObserver(measureOverflow)
      : null;
    resizeObserver?.observe(observedElement);
    window.addEventListener("resize", measureOverflow, { passive: true });

    return () => {
      if (frame && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(frame);
      }
      resizeObserver?.disconnect();
      window.removeEventListener("resize", measureOverflow);
    };
  }, [comment]);

  const showPreview = !isExpanded && isOverflowing !== false;

  return (
    <>
      <p
        id={commentId}
        ref={commentRef}
        className={`public-review-card__comment${showPreview ? " public-review-card__comment--collapsed" : ""}`}
      >
        {comment || "Sin comentario."}
      </p>
      {isOverflowing ? (
        <button
          type="button"
          className="public-review-card__toggle"
          aria-expanded={isExpanded}
          aria-controls={commentId}
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          {isExpanded ? "Leer menos" : "Leer más"}
        </button>
      ) : null}
    </>
  );
}

function ReviewCreationForm({ code, ownerId, productBrand, productName, onPublished, onRace }) {
  const scopeKey = `review-create:${code}:${ownerId}`;
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [rating, setRating] = useState("5");
  const [comment, setComment] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorRevision, setErrorRevision] = useState(0);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const submittingRef = useRef(false);
  const requestRef = useRef(null);
  const noticeId = `public-review-error-${code}`;
  const trimmedName = productName?.trim();
  const trimmedBrand = productBrand?.trim();
  const productLabel = trimmedName
    ? trimmedBrand && !trimmedName.toLowerCase().startsWith(trimmedBrand.toLowerCase())
      ? `${trimmedBrand} ${trimmedName}`
      : trimmedName
    : trimmedBrand;

  useEffect(() => () => requestRef.current?.abort(), []);

  const handleRatingChange = (event) => {
    setRating(event.target.value);
    setFieldErrors((current) => {
      if (!current.rating) return current;
      const next = { ...current };
      delete next.rating;
      return next;
    });
  };

  const handleCommentChange = (event) => {
    setComment(event.target.value);
    setFieldErrors((current) => {
      if (!current.comment) return current;
      const next = { ...current };
      delete next.comment;
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;

    const nextFieldErrors = {};
    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      nextFieldErrors.rating = "Elige una calificación del 1 al 5.";
    }
    if (comment.length > 2000) {
      nextFieldErrors.comment = "El comentario no puede superar los 2000 caracteres.";
    }
    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setError("");
      setErrorRevision((revision) => revision + 1);
      return;
    }

    requestRef.current?.abort();
    const request = beginRequest();
    requestRef.current = request.controller;
    submittingRef.current = true;
    setIsSaving(true);
    setFieldErrors({});
    setError("");

    try {
      await createReview(
        {
          code,
          rating: numericRating,
          comment: comment.trim() || null,
        },
        request.signal
      );
      if (request.isCurrent()) onPublished();
    } catch (requestError) {
      if (!request.isCurrent()) return;
      if (requestError?.code === "review_exists") {
        onRace("review_exists");
        return;
      }
      if (requestError?.code === "review_not_eligible") {
        onRace("review_not_eligible");
        return;
      }

      const serverFieldErrors = toCamelFieldErrors(getFieldErrors(requestError));
      if (serverFieldErrors.rating || serverFieldErrors.comment) {
        setFieldErrors(serverFieldErrors);
        setErrorRevision((revision) => revision + 1);
      } else {
        setError(getFormErrorMessage(requestError, "No pudimos publicar tu reseña."));
      }
    } finally {
      endRequest(request);
      if (requestRef.current === request.controller) requestRef.current = null;
      submittingRef.current = false;
      if (request.isCurrent()) setIsSaving(false);
    }
  };

  return (
    <form className="public-review-creation" onSubmit={handleSubmit} noValidate>
      <div className="public-review-creation__heading">
        <div>
          <h3>Publica tu reseña</h3>
          {productLabel ? (
            <p>{productLabel}</p>
          ) : (
            <p>Cuéntales a otras personas cómo fue tu experiencia con esta guitarra.</p>
          )}
        </div>
      </div>
      <FormErrorSummary
        errors={fieldErrors}
        fieldIdMap={{ rating: `${noticeId}-rating`, comment: `${noticeId}-comment` }}
        fieldLabelMap={FIELD_LABELS}
        focusKey={errorRevision}
        id={noticeId}
      />
      <ReviewFormFields
        comment={comment}
        fieldErrors={fieldErrors}
        fieldIdPrefix={noticeId}
        isSaving={isSaving}
        noticeId={noticeId}
        onCommentChange={handleCommentChange}
        onRatingChange={handleRatingChange}
        rating={rating}
      />
      {error ? (
        <InlineAlert className="account-message account-message--error" variant="request">
          {error}
        </InlineAlert>
      ) : null}
      <div className="public-review-creation__actions">
        <ReviewCharacterCount comment={comment} />
        <button
          type="submit"
          className="catalog-detail__action"
          disabled={isSaving}
          aria-busy={isSaving}
        >
          {isSaving ? "Publicando…" : "Publicar reseña"}
        </button>
      </div>
    </form>
  );
}

export default function PublicReviewsSection({ code, productBrand, productName }) {
  const { status: authStatus, user } = useAuth();
  const eligibilityScopeKey =
    `review-eligibility:${code}:${authStatus}:${user?.id ?? "anonymous"}`;
  const {
    beginRequest: beginEligibilityRequest,
    endRequest: endEligibilityRequest,
  } = useRequestScope(eligibilityScopeKey);
  const { beginRequest, endRequest } = useRequestScope(
    "public-reviews:" + code,
    { authScoped: false }
  );
  const [page, setPage] = useState(1);
  const [reviewPage, setReviewPage] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [eligibilityState, setEligibilityState] = useState(null);
  const requestRef = useRef(null);
  const eligibilityRequestRef = useRef(null);
  const requestedPageRef = useRef(1);

  const loadPage = useCallback((targetPage) => {
    requestRef.current?.abort();
    requestedPageRef.current = targetPage;
    const request = beginRequest();
    requestRef.current = request.controller;
    setStatus("loading");
    setError("");

    void getPublicReviews(code, request.signal, targetPage, PAGE_SIZE)
      .then((response) => {
        if (!request.isCurrent()) return;
        requestedPageRef.current = response.page;
        setPage(response.page);
        setReviewPage(response);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getFormErrorMessage(requestError, "No pudimos cargar las reseñas del producto."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (requestRef.current === request.controller) requestRef.current = null;
      });
  }, [beginRequest, code, endRequest]);

  const loadEligibility = useCallback((notice = null) => {
    eligibilityRequestRef.current?.abort();
    const request = beginEligibilityRequest();
    eligibilityRequestRef.current = request.controller;
    setEligibilityState({ scopeKey: eligibilityScopeKey, status: "loading" });

    void getReviewEligibility(code, request.signal)
      .then((eligibility) => {
        if (!request.isCurrent()) return;
        setEligibilityState({
          scopeKey: eligibilityScopeKey,
          status: "ready",
          eligibility,
          notice: eligibility.status === "not_eligible" ? notice : null,
        });
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setEligibilityState({
          scopeKey: eligibilityScopeKey,
          status: "error",
          error: getFormErrorMessage(
            requestError,
            "No pudimos comprobar si puedes reseñar esta guitarra."
          ),
        });
      })
      .finally(() => {
        endEligibilityRequest(request);
        if (eligibilityRequestRef.current === request.controller) {
          eligibilityRequestRef.current = null;
        }
      });
  }, [
    beginEligibilityRequest,
    code,
    eligibilityScopeKey,
    endEligibilityRequest,
  ]);

  useEffect(() => {
    requestedPageRef.current = 1;
    setPage(1);
    setReviewPage(null);
    loadPage(1);
    return () => requestRef.current?.abort();
  }, [code, loadPage]);

  useEffect(() => {
    eligibilityRequestRef.current?.abort();
    if (authStatus !== "authenticated") {
      setEligibilityState({ scopeKey: eligibilityScopeKey, status: "idle" });
      return undefined;
    }
    setEligibilityState({ scopeKey: eligibilityScopeKey, status: "loading" });
    loadEligibility();
    return () => eligibilityRequestRef.current?.abort();
  }, [authStatus, eligibilityScopeKey, loadEligibility]);

  const visibleEligibility =
    eligibilityState?.scopeKey === eligibilityScopeKey ? eligibilityState : null;
  const eligibilityStatus = visibleEligibility?.eligibility?.status;
  const total = reviewPage?.total ?? 0;
  const pageSize = reviewPage?.pageSize ?? PAGE_SIZE;
  const pageCount = total === 0 ? 1 : Math.ceil(total / pageSize);
  const hasPrevious = page > 1;
  const hasNext = page < pageCount;

  const markPublished = () => {
    setEligibilityState({
      scopeKey: eligibilityScopeKey,
      status: "ready",
      eligibility: { status: "already_reviewed" },
      notice: {
        variant: "success",
        text: "Tu reseña se publicó correctamente.",
      },
    });
    loadPage(1);
  };

  const markRace = (raceStatus) => {
    if (raceStatus === "review_exists") {
      loadEligibility();
      return;
    }
    loadEligibility({
      variant: "warning",
      text: "El pedido todavía no figura como entregado. Puedes volver a comprobarlo desde aquí.",
    });
  };

  return (
    <section className="public-reviews" aria-labelledby="public-reviews-title" aria-busy={status === "loading"}>
      <div className="public-reviews__heading">
        <div>
          <p className="catalog-page__eyebrow">Opiniones de la comunidad</p>
          <h2 id="public-reviews-title">Reseñas de clientes</h2>
        </div>
        {reviewPage ? <p className="public-reviews__summary" aria-live="polite">{reviewPage.averageRating.toFixed(1)} / 5 · {total} {total === 1 ? "reseña" : "reseñas"}</p> : null}
      </div>

      {authStatus === "authenticated" && visibleEligibility?.status === "loading" ? (
        <p className="public-reviews__status" role="status">Comprobando si puedes reseñar esta guitarra…</p>
      ) : null}
      {authStatus === "authenticated" && visibleEligibility?.status === "error" ? (
        <div className="public-reviews__eligibility-error">
          <InlineAlert variant="request" className="account-message account-message--error">{visibleEligibility.error}</InlineAlert>
          <button type="button" className="catalog-detail__action catalog-detail__action--secondary" onClick={() => loadEligibility()}>Reintentar</button>
        </div>
      ) : null}
      {authStatus === "authenticated" && eligibilityStatus === "eligible" ? (
        <ReviewCreationForm
          key={`${code}:${user?.id ?? "user"}`}
          code={code}
          ownerId={user?.id ?? "user"}
          productBrand={productBrand}
          productName={productName}
          onPublished={markPublished}
          onRace={markRace}
        />
      ) : null}
      {authStatus === "authenticated" && eligibilityStatus === "already_reviewed" ? (
        <div className="public-review-eligibility">
          {visibleEligibility.notice ? (
            <InlineAlert variant={visibleEligibility.notice.variant}>{visibleEligibility.notice.text}</InlineAlert>
          ) : <p>Ya publicaste una reseña para esta guitarra.</p>}
          <Link className="catalog-detail__action catalog-detail__action--secondary" to={routeBuilders.profile("reviews")}>
            Ver tus reseñas
          </Link>
        </div>
      ) : null}
      {authStatus === "authenticated" && eligibilityStatus === "review_deleted" ? (
        <p className="public-review-eligibility">La reseña anterior se eliminó y no se puede publicar otra para esta guitarra.</p>
      ) : null}
      {authStatus === "authenticated" && eligibilityStatus === "not_eligible" && visibleEligibility.notice ? (
        <div className="public-reviews__eligibility-error">
          <InlineAlert variant="warning">{visibleEligibility.notice.text}</InlineAlert>
          <button type="button" className="catalog-detail__action catalog-detail__action--secondary" onClick={() => loadEligibility()}>Comprobar de nuevo</button>
        </div>
      ) : null}

      {status === "loading" ? <p className="public-reviews__status" role="status">Cargando reseñas…</p> : null}
      {status === "error" ? (
        <div className="public-reviews__error">
          <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert>
          <button type="button" className="catalog-detail__action" onClick={() => loadPage(requestedPageRef.current)}>Reintentar</button>
        </div>
      ) : null}
      {status === "ready" && reviewPage?.items.length === 0 ? <p className="public-reviews__status">Aún no hay reseñas publicadas.</p> : null}
      {status === "ready" && reviewPage?.items.length > 0 ? (
        <>
          <ul className="public-reviews__list">
            {reviewPage.items.map((review) => (
              <li key={review.reviewId}>
                <article className="public-review-card" aria-labelledby={"public-review-" + review.reviewId}>
                  <div className="public-review-card__heading">
                    <h3 id={"public-review-" + review.reviewId}>{review.authorDisplayName}</h3>
                    <span className="public-review-card__rating">{review.rating} / 5</span>
                  </div>
                  <p className="public-review-card__date">{formatDate(review.createdAt) || "Fecha no disponible"}</p>
                  <PublicReviewComment reviewId={review.reviewId} comment={review.comment} />
                </article>
              </li>
            ))}
          </ul>
          {pageCount > 1 ? (
            <PaginationControls
              page={page}
              pageCount={pageCount}
              label="Páginas de reseñas de clientes"
              className="public-reviews__pagination"
              previousClassName="catalog-detail__action catalog-detail__action--secondary"
              nextClassName="catalog-detail__action"
              previousDisabled={!hasPrevious}
              nextDisabled={!hasNext}
              onPrevious={() => loadPage(page - 1)}
              onNext={() => loadPage(page + 1)}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

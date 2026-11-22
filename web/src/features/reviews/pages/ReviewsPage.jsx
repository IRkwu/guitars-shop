import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth/hooks/useAuth.js";
import { routeBuilders, routes } from "../../../app/routes.js";
import {
  getFieldErrors,
  getFormErrorMessage,
  toCamelFieldErrors,
} from "../../../shared/errors/formErrors.js";
import { useRequestScope } from "../../../shared/hooks/useRequestScope.js";
import DestructiveTextButton from "../../../shared/ui/DestructiveTextButton.jsx";
import Dialog from "../../../shared/ui/Dialog.jsx";
import FormErrorSummary from "../../../shared/ui/forms/FormErrorSummary.jsx";
import InlineAlert from "../../../shared/ui/InlineAlert.jsx";
import PaginationControls from "../../../shared/ui/data/PaginationControls.jsx";
import { formatDate } from "../../../utils/common.js";
import { ReviewCharacterCount, ReviewFormFields } from "../components/ReviewFormFields.jsx";
import "../styles/reviews.css";
import {
  deleteReview,
  listReviews,
  updateReview,
} from "../api/reviewsApi.js";

const PAGE_SIZE = 8;
const EMPTY_EDIT_FEEDBACK = Object.freeze({ fieldErrors: {}, message: "" });
const REVIEW_FIELD_LABELS = Object.freeze({
  rating: "la calificación",
  comment: "el comentario",
});

const localErrorsFor = (form) => {
  const errors = {};
  const rating = Number(form.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = "Elige una calificación del 1 al 5.";
  if (form.comment.length > 2000) errors.comment = "El comentario no puede superar los 2000 caracteres.";
  return errors;
};

export default function ReviewsPage() {
  const { status: authStatus, user } = useAuth();
  const scopeKey = authStatus + ":" + (user?.id ?? "anonymous");
  const { beginRequest, endRequest } = useRequestScope(scopeKey);
  const [reviews, setReviews] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editingForm, setEditingForm] = useState({ rating: "5", comment: "" });
  const [editFeedback, setEditFeedback] = useState(EMPTY_EDIT_FEEDBACK);
  const [editErrorRevision, setEditErrorRevision] = useState(0);
  const [busyId, setBusyId] = useState(null);
  const [busyAction, setBusyAction] = useState(null);
  const loadRequestRef = useRef(null);
  const editTriggerRef = useRef(null);
  const scopeRef = useRef(scopeKey);

  const loadReviews = useCallback(() => {
    loadRequestRef.current?.abort();
    const request = beginRequest();
    loadRequestRef.current = request.controller;
    setStatus("loading");
    setError("");

    void listReviews(request.signal, page, PAGE_SIZE)
      .then((response) => {
        if (!request.isCurrent()) return;
        const pageCount = Math.max(1, Math.ceil(response.total / response.pageSize));
        setTotal(response.total);
        setPageSize(response.pageSize);
        if (page > pageCount) {
          setPage(pageCount);
          return;
        }
        setReviews(response.items);
        setStatus("ready");
      })
      .catch((requestError) => {
        if (!request.isCurrent()) return;
        setError(getFormErrorMessage(requestError, "No pudimos cargar tus reseñas."));
        setStatus("error");
      })
      .finally(() => {
        endRequest(request);
        if (loadRequestRef.current === request.controller) loadRequestRef.current = null;
      });
  }, [beginRequest, endRequest, page]);

  useEffect(() => {
    const scopeChanged = scopeRef.current !== scopeKey;
    scopeRef.current = scopeKey;
    if (scopeChanged) {
      setPage(1);
      setReviews([]);
      setTotal(0);
      setPageSize(PAGE_SIZE);
      setStatus("loading");
      setError("");
      setEditingId(null);
      setEditFeedback(EMPTY_EDIT_FEEDBACK);
      setBusyId(null);
      setBusyAction(null);
    }
    if (scopeChanged && page !== 1) {
      return () => loadRequestRef.current?.abort();
    }
    loadReviews();
    return () => loadRequestRef.current?.abort();
  }, [loadReviews, page, scopeKey]);

  const startEdit = (review, trigger) => {
    editTriggerRef.current = trigger;
    setEditingId(review.reviewId);
    setEditingForm({ rating: String(review.rating), comment: review.comment ?? "" });
    setEditFeedback(EMPTY_EDIT_FEEDBACK);
    setError("");
  };

  const closeEdit = () => {
    if (busyId === editingId) return;
    setEditingId(null);
    setEditFeedback(EMPTY_EDIT_FEEDBACK);
  };

  const handleEditChange = (event) => {
    const { name, value } = event.target;
    setEditingForm((current) => ({ ...current, [name]: value }));
    setEditFeedback((current) => {
      if (!current.message && !current.fieldErrors[name]) return current;
      const nextFieldErrors = { ...current.fieldErrors };
      delete nextFieldErrors[name];
      return { fieldErrors: nextFieldErrors, message: "" };
    });
  };

  const saveEdit = async (reviewId) => {
    const localErrors = localErrorsFor(editingForm);
    if (Object.keys(localErrors).length > 0) {
      setEditFeedback({
        fieldErrors: localErrors,
        message: "",
      });
      setEditErrorRevision((revision) => revision + 1);
      return;
    }

    const request = beginRequest();
    setBusyId(reviewId);
    setBusyAction("saving");
    setEditFeedback(EMPTY_EDIT_FEEDBACK);
    setError("");
    try {
      const updatedReview = await updateReview(
        reviewId,
        { rating: Number(editingForm.rating), comment: editingForm.comment.trim() || null },
        request.signal
      );
      if (!request.isCurrent()) return;
      setReviews((current) => current.map((review) => review.reviewId === reviewId
        ? { ...review, ...updatedReview, guitar: review.guitar }
        : review));
      setEditingId(null);
      setEditFeedback(EMPTY_EDIT_FEEDBACK);
    } catch (requestError) {
      if (request.isCurrent()) {
        const nextFieldErrors = toCamelFieldErrors(getFieldErrors(requestError));
        setEditFeedback({
          fieldErrors: nextFieldErrors,
          message: nextFieldErrors.rating || nextFieldErrors.comment
            ? ""
            : getFormErrorMessage(requestError, "No pudimos actualizar esta reseña."),
        });
        setEditErrorRevision((revision) => revision + 1);
      }
    } finally {
      endRequest(request);
      if (request.isCurrent()) {
        setBusyId(null);
        setBusyAction(null);
      }
    }
  };

  const removeReview = async (reviewId) => {
    if (busyId !== null) return;
    const request = beginRequest();
    setBusyId(reviewId);
    setBusyAction("deleting");
    setError("");
    try {
      await deleteReview(reviewId, request.signal);
      if (!request.isCurrent()) return;
      loadReviews();
    } catch (requestError) {
      if (request.isCurrent()) setError(getFormErrorMessage(requestError, "No pudimos eliminar esta reseña."));
    } finally {
      endRequest(request);
      if (request.isCurrent()) {
        setBusyId(null);
        setBusyAction(null);
      }
    }
  };

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const changePage = (nextPage) => {
    if (
      busyId !== null ||
      !Number.isSafeInteger(nextPage) ||
      nextPage < 1 ||
      nextPage > pageCount
    ) return;
    setStatus("loading");
    setPage(nextPage);
  };

  const editingReview = reviews.find((review) => review.reviewId === editingId) ?? null;
  const editingFieldPrefix = editingId === null ? "edit-review" : `edit-review-${editingId}`;
  const editingNoticeId = editingId === null ? "edit-review-error-summary" : `edit-error-summary-${editingId}`;
  const isEditingSaving = busyId === editingId;

  if (scopeRef.current !== scopeKey || status === "loading") return <section className="account-panel" aria-busy="true"><p role="status">Cargando reseñas…</p></section>;
  if (status === "error") return (
    <section className="account-panel" aria-labelledby="reviews-error-title">
      <h2 id="reviews-error-title">Reseñas no disponibles</h2>
      <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert>
      <button type="button" className="account-button" onClick={loadReviews}>Reintentar</button>
    </section>
  );

  return (
    <section className="account-panel account-panel--paginated" aria-labelledby="reviews-title">
      <div className="account-panel__heading"><div><p className="account-panel__eyebrow">Opiniones sobre productos</p><h2 id="reviews-title">Tus reseñas</h2></div><p className="account-panel__hint">Para publicar una reseña, primero recibe la guitarra y luego hazlo desde su ficha. Revisa tus <Link to={routeBuilders.profile("orders")}>pedidos</Link> o vuelve al <Link to={routes.catalog}>catálogo</Link>.</p></div>
      {error ? <InlineAlert variant="request" className="account-message account-message--error">{error}</InlineAlert> : null}
      {total === 0 ? <p className="account-message">Aún no tienes reseñas.</p> : (
        <div className="owner-reviews-page__list-shell">
          <ul className="account-card-list owner-reviews-page__grid">
            {reviews.map((review) => (
              <li className="account-card owner-reviews-page__card" key={review.reviewId}>
              <div className="account-card__heading"><div><h3>{review.guitar.displayName}</h3><p className="account-card__meta">Código: {review.guitar.code} · {formatDate(review.createdAt) || "Fecha no disponible"}</p></div><span className="account-status account-status--delivered">{review.rating} / 5</span></div>
              <p className="owner-reviews-page__comment">{review.comment || "Sin comentario."}</p>
              <div className="account-card__footer">
                <Link className="account-card__action account-card__action--secondary" to={routeBuilders.guitarDetail(review.guitar.code)}>
                  Ver producto
                </Link>
                <button type="button" className="account-card__action account-card__action--secondary"
                  onClick={(event) => startEdit(review, event.currentTarget)} disabled={busyId !== null} aria-haspopup="dialog">
                  Editar
                </button>
                <DestructiveTextButton onClick={() => void removeReview(review.reviewId)} disabled={busyId !== null}>
                  {busyAction === "deleting" && busyId === review.reviewId ? "Eliminando…" : "Eliminar"}
                </DestructiveTextButton>
              </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {total > 0 ? (
        <PaginationControls
          page={page}
          pageCount={pageCount}
          total={total}
          label="Páginas de tus reseñas"
          previousDisabled={busyId !== null || page <= 1}
          nextDisabled={busyId !== null || page >= pageCount}
          onPrevious={() => changePage(page - 1)}
          onNext={() => changePage(page + 1)}
        />
      ) : null}
      <Dialog
        open={Boolean(editingReview)}
        title={editingReview ? `Editar reseña de ${editingReview.guitar.displayName}` : "Editar reseña"}
        closeLabel="Cerrar edición de reseña"
        className="account-edit-dialog owner-review-edit-dialog"
        initialFocusSelector='input[name="rating"]:checked'
        triggerRef={editTriggerRef}
        closeOnBackdrop={false}
        closeOnEscape={!isEditingSaving}
        showClose={!isEditingSaving}
        onClose={closeEdit}
      >
        {editingReview ? (
          <form
            className="public-review-creation owner-review-edit-form"
            aria-describedby={editFeedback.message ? `edit-feedback-${editingId}` : undefined}
            onSubmit={(event) => {
              event.preventDefault();
              void saveEdit(editingId);
            }}
            noValidate
          >
            <FormErrorSummary
              errors={editFeedback.fieldErrors}
              fieldIdMap={{
                rating: `${editingFieldPrefix}-rating`,
                comment: `${editingFieldPrefix}-comment`,
              }}
              fieldLabelMap={REVIEW_FIELD_LABELS}
              focusKey={editErrorRevision}
              id={editingNoticeId}
            />
            <ReviewFormFields
              comment={editingForm.comment}
              fieldErrors={editFeedback.fieldErrors}
              fieldIdPrefix={editingFieldPrefix}
              isSaving={isEditingSaving}
              noticeId={editingNoticeId}
              onCommentChange={handleEditChange}
              onRatingChange={handleEditChange}
              rating={editingForm.rating}
            />
            {editFeedback.message ? (
              <InlineAlert
                id={`edit-feedback-${editingId}`}
                className="account-message account-message--error"
                variant="request"
              >
                {editFeedback.message}
              </InlineAlert>
            ) : null}
            <div className="public-review-creation__actions owner-review-edit-form__actions">
              <ReviewCharacterCount comment={editingForm.comment} />
              <div>
                <button type="button" className="account-button account-card__action--secondary" onClick={closeEdit} disabled={isEditingSaving}>
                  Cancelar
                </button>
                <button type="submit" className="account-button" disabled={isEditingSaving} aria-busy={isEditingSaving}>
                  {isEditingSaving ? "Guardando…" : "Guardar cambios"}
                </button>
              </div>
            </div>
          </form>
        ) : null}
      </Dialog>
    </section>
  );
}

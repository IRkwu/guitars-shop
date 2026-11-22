import FormField from "../../../shared/ui/forms/FormField.jsx";

export function ReviewFormFields({
  comment,
  fieldErrors,
  fieldIdPrefix,
  isSaving,
  noticeId,
  onCommentChange,
  onRatingChange,
  rating,
}) {
  const ratingId = `${fieldIdPrefix}-rating`;
  const commentId = `${fieldIdPrefix}-comment`;

  return (
    <div className="public-review-creation__fields">
      <fieldset className="public-review-creation__rating">
        <legend>Calificación <span aria-hidden="true">*</span></legend>
        <div className="public-review-creation__rating-options">
          {[1, 2, 3, 4, 5].map((value) => (
            <label
              className="public-review-creation__rating-option"
              data-selected={rating === String(value) ? "true" : undefined}
              key={value}
            >
              <input
                aria-label={`${value} de 5`}
                aria-describedby={fieldErrors.rating ? noticeId : undefined}
                aria-invalid={fieldErrors.rating ? "true" : undefined}
                checked={rating === String(value)}
                disabled={isSaving}
                id={value === 1 ? ratingId : undefined}
                name="rating"
                onChange={onRatingChange}
                required={value === 1}
                type="radio"
                value={value}
              />
              <span aria-hidden="true">{value}</span>
            </label>
          ))}
        </div>
        <p className="public-review-creation__rating-value" aria-live="polite" aria-atomic="true">
          {rating} de 5
        </p>
      </fieldset>
      <FormField
        className="account-field public-review-creation__comment"
        id={commentId}
        label="Comentario (opcional)"
        error={fieldErrors.comment}
        errorNoticeId={noticeId}
      >
        <textarea
          name="comment"
          value={comment}
          onChange={onCommentChange}
          maxLength={2000}
          disabled={isSaving}
          autoComplete="off"
          placeholder="¿Qué te gustó de esta guitarra?"
        />
      </FormField>
    </div>
  );
}

export function ReviewCharacterCount({ comment }) {
  return (
    <span className="public-review-creation__character-count">
      {comment.length} / 2000
    </span>
  );
}

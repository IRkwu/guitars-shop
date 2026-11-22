import logging
from contextvars import ContextVar

SERVICE_NAME = "guitars-shop-api"
DEFAULT_EVENT = "application_event"
DEFAULT_REQUEST_ID = "-"

request_id_context: ContextVar[str | None] = ContextVar(
    "request_id_context",
    default=None,
)


def get_request_id() -> str | None:
    return request_id_context.get()


class StructuredLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.service = getattr(record, "service", None) or SERVICE_NAME
        record.event = getattr(record, "event", None) or DEFAULT_EVENT
        record.request_id = (
            get_request_id() or getattr(record, "request_id", None) or DEFAULT_REQUEST_ID
        )
        return True


def configure_logging() -> None:
    root_logger = logging.getLogger()
    if not root_logger.handlers:
        logging.basicConfig(
            level=logging.INFO,
            format=(
                "timestamp=%(asctime)s level=%(levelname)s "
                "service=%(service)s event=%(event)s "
                "request_id=%(request_id)s logger=%(name)s message=%(message)s"
            ),
        )

    for handler in root_logger.handlers:
        if not any(isinstance(log_filter, StructuredLogFilter) for log_filter in handler.filters):
            handler.addFilter(StructuredLogFilter())

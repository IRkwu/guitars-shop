import { useEffect, useRef } from 'react';
import { toast } from 'react-toastify';

export default function useCatalogFailureToast(status, message, toastId) {
  const notified = useRef(false);
  useEffect(() => {
    if (status !== 'error') {
      notified.current = false;
      return;
    }
    if (notified.current || !message) return;
    notified.current = true;
    toast.error(message, { toastId });
  }, [message, status, toastId]);
}

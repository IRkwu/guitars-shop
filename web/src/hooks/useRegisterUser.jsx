import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { routes } from "../app/routes.js";
import { registerUser } from "../features/auth/api/registrationApi.js";
import { REGISTRATION_SUCCESS_MESSAGE } from "../features/auth/model/registrationMessages.js";
import { fromMobileDigits } from "../shared/validation/userFieldRules.js";

const useRegisterUser = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    birth_date: "",
    rut: "",
    password: "",
  });
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState("");
  const [status, setStatus] = useState("idle");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const controllerRef = useRef(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    let newValue = value;

    if (name === "phone") {
      newValue = fromMobileDigits(value, formData.phone.slice(1));
    }

    if (name === "rut") {
      newValue = value.toUpperCase().replace(/\./g, "");

      if (!/^[0-9K-]*$/.test(newValue)) return;
      if ((newValue.match(/-/g) || []).length > 1) return;

      const parts = newValue.split("-");
      if (parts.length === 2 && parts[1].length > 1) return;
      if (newValue.length > 10) return;
    }

    setFormData((prev) => ({
      ...prev,
      [name]: newValue,
    }));
    if (error) setError(null);
    if (status === "error") setStatus("idle");
  };

  const handleSubmit = useCallback(async (e) => {
    e?.preventDefault();
    if (submittingRef.current) return [null, null];

    const controller = new AbortController();
    controllerRef.current = controller;
    submittingRef.current = true;
    setIsSubmitting(true);
    setStatus("submitting");
    setError(null);
    setSuccessMessage("");

    try {
      const data = await registerUser(formData, controller.signal);
      setSuccessMessage(REGISTRATION_SUCCESS_MESSAGE);
      setError(null);
      setStatus("success");
      navigate(routes.login, {
        replace: true,
        state: { registrationSuccess: true },
      });
      return [data, null];
    } catch (err) {
      if (err?.code === "abort_error" && controller.signal.aborted) {
        return [null, err];
      }
      setError(err);
      setSuccessMessage("");
      setStatus("error");
      return [null, err];
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [formData, navigate]);

  return {
    formData,
    error,
    successMessage,
    status,
    isSubmitting,
    handleChange,
    handleSubmit,
  };
};

export default useRegisterUser;

import re
from datetime import date, datetime

_PERSON_NAME_PATTERN = re.compile(r"^[^\W\d_]+(?:[ '\-][^\W\d_]+)*$")
_CHILEAN_MOBILE_PATTERN = re.compile(r"^(?:\+?56)?(9\d{8})$")
PERSON_NAME_MIN_LENGTH = 2
PERSON_NAME_MAX_LENGTH = 50
EMAIL_MAX_LENGTH = 254


def calculate_check_digit(rut: str) -> str:
    rut = rut[::-1]
    multipliers = [2, 3, 4, 5, 6, 7, 2, 3, 4, 5, 6, 7]
    total = sum(int(rut[i]) * multipliers[i] for i in range(len(rut)))
    rest = total % 11
    check_digit = 11 - rest
    if check_digit == 11:
        return "0"
    elif check_digit == 10:
        return "K"
    return str(check_digit)


def validate_rut(rut: str) -> str:
    if len(rut) < 9 or len(rut) > 10:
        raise ValueError('El RUT debe tener entre 9 y 10 caracteres y guión "-"')

    rut = re.sub(r"\.", "", rut).upper()

    if not re.match(r"^\d{7,8}-[0-9K]$", rut):
        raise ValueError("El RUT debe tener el formato 12.345.678-K.")

    rut_numeric = rut[:-2]
    check_digit = rut[-1]
    calculated_check_digit = calculate_check_digit(rut_numeric)

    if calculated_check_digit != check_digit:
        raise ValueError(f"El dígito verificador del RUT: {rut} es incorrecto.")

    return rut


def validate_person_name(value: str | None) -> str | None:
    if value is None:
        return value
    name = value.strip()
    if (
        not PERSON_NAME_MIN_LENGTH <= len(name) <= PERSON_NAME_MAX_LENGTH
        or _PERSON_NAME_PATTERN.fullmatch(name) is None
    ):
        raise ValueError(
            "Usa solo letras, espacios, apóstrofo o guion (2 a 50 caracteres)."
        )
    return name


def validate_email_length(value: str | None) -> str | None:
    if value is not None and len(value) > EMAIL_MAX_LENGTH:
        raise ValueError("El correo no puede superar 254 caracteres.")
    return value


def validate_phone_number(phone: str | None) -> str | None:
    if phone is None:
        return phone
    match = _CHILEAN_MOBILE_PATTERN.fullmatch(re.sub(r" ", "", phone))
    if match is None:
        raise ValueError("Ingresa un celular chileno: +56 9 y 8 dígitos.")
    return match.group(1)


def validate_birth_date(birth_date: str) -> str:
    try:
        birth_date_obj = datetime.strptime(birth_date, "%Y-%m-%d").date()
    except ValueError:
        raise ValueError("Formato de fecha inválido.") from None

    today = date.today()
    age = (
        today.year
        - birth_date_obj.year
        - ((today.month, today.day) < (birth_date_obj.month, birth_date_obj.day))
    )
    if age < 13 or age > 65:
        raise ValueError("La edad debe estar entre 13 y 65 años.")

    return birth_date


def validate_birth_date_admin(birth_date: str) -> str:
    try:
        birth_date_obj = datetime.strptime(birth_date, "%Y-%m-%d").date()
    except ValueError:
        raise ValueError("Formato de fecha inválido.") from None

    today = date.today()
    age = (
        today.year
        - birth_date_obj.year
        - ((today.month, today.day) < (birth_date_obj.month, birth_date_obj.day))
    )
    if age < 18 or age > 65:
        raise ValueError("La edad debe estar entre 18 y 65 años.")

    return birth_date

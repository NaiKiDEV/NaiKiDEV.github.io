import { useState } from "react";
import {
  EMPTY_DELIVERY,
  validate,
  type Field,
  type FieldErrors,
} from "../shared/delivery";
import { submitDelivery } from "../services/delivery-api";

type Status = "editing" | "sending" | "sent";

const GENERIC = "Something went wrong. Try again.";

export function useDeliveryForm() {
  const [values, setValues] = useState(EMPTY_DELIVERY);
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("editing");

  const local = tried ? validate(values) : {};
  const errors: FieldErrors = { ...local, ...server };

  function change(field: Field, value: string) {
    setValues((v) => ({ ...v, [field]: value }));
    setServer(({ [field]: _, ...rest }) => rest);
  }

  async function submit() {
    setTried(true);
    if (Object.keys(validate(values)).length > 0) return;
    setStatus("sending");
    setMessage(null);
    try {
      const result = await submitDelivery(values);
      if (result.ok) return setStatus("sent");
      setServer(result.fields);
      setMessage(result.message);
    } catch {
      setMessage(GENERIC);
    }
    setStatus("editing");
  }

  return { values, errors, message, status, change, submit };
}

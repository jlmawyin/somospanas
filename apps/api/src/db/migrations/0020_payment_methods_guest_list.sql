-- NAP-13: pagos directos, aviso de pago del invitado y lista participativa.
-- Aditiva; depende de 0001–0019 y no las modifica. Aplica a reuniones nuevas con proveedor 'none'.
-- payment_methods es texto plano escrito por el organizador; nunca HTML ni enlaces automáticos.

ALTER TABLE events
  ADD COLUMN payment_methods text NULL,
  ADD COLUMN guest_list text NOT NULL DEFAULT 'private';

ALTER TABLE events
  ADD CONSTRAINT events_payment_methods_len
    CHECK (payment_methods IS NULL OR char_length(payment_methods) BETWEEN 1 AND 500),
  ADD CONSTRAINT events_guest_list_modes
    CHECK (guest_list IN ('private', 'participants'));

ALTER TABLE guests
  ADD COLUMN paid_declared_at timestamptz NULL,
  ADD COLUMN paid_confirmed_at timestamptz NULL;

COMMENT ON COLUMN events.payment_methods IS 'NAP-13: medios de pago en texto plano que comparte el organizador; máximo 500 caracteres.';
COMMENT ON COLUMN events.guest_list IS 'NAP-13: private (reservada) o participants (los integrantes ven quiénes van).';
COMMENT ON COLUMN guests.paid_declared_at IS 'NAP-13: primera vez que el invitado pulsó «Ya pagué». Es un aviso, no un pago verificado.';
COMMENT ON COLUMN guests.paid_confirmed_at IS 'NAP-13: el organizador confirmó que recibió el pago.';

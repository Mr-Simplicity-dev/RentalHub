ALTER TABLE support_ticket_replies
  ADD COLUMN IF NOT EXISTS whatsapp_reply_to_message_id varchar(255),
  ADD COLUMN IF NOT EXISTS whatsapp_message_phone_id text;

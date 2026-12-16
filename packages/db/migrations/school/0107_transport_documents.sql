-- kind: expand
-- The papers a route's vehicle, driver and attendant hold (docs/module-plan.md §5.8): the kinds come from transport.documents,
-- each with its number and when it runs out, so the transport office and the driver are reminded before it does.
CREATE TABLE IF NOT EXISTS "transport_documents" (
  "route_id" text COLLATE "C" NOT NULL REFERENCES "transport_routes"("id") ON DELETE CASCADE,
  "type_key" text COLLATE "C" NOT NULL,
  "number" text NOT NULL DEFAULT '',
  "expires_on" date,
  "by_name" text NOT NULL DEFAULT '',
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("route_id", "type_key")
);

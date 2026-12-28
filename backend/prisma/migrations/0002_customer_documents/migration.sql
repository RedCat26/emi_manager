-- Migration 0002_customer_documents: Encrypted customer KYC & agreement document metadata

CREATE TYPE "DocumentType" AS ENUM ('PAN', 'AADHAAR', 'CUSTOMER_PHOTO', 'CHEQUE', 'AGREEMENT');

CREATE TABLE "customer_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_id" UUID NOT NULL,
    "document_type" "DocumentType" NOT NULL,
    "document_label" VARCHAR(60),
    "file_name" VARCHAR(255) NOT NULL,
    "storage_key" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "file_size" INTEGER NOT NULL,
    "encryption_alg" VARCHAR(32) NOT NULL DEFAULT 'aes-256-gcm',
    "uploaded_by" UUID,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_documents_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_customer_documents_size_valid" CHECK ("file_size" > 0 AND "file_size" <= 10485760),
    CONSTRAINT "customer_documents_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "customer_documents_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "customer_documents_storage_key_key" ON "customer_documents"("storage_key");
CREATE INDEX "customer_documents_customer_id_idx" ON "customer_documents"("customer_id");
CREATE INDEX "customer_documents_customer_id_document_type_idx" ON "customer_documents"("customer_id", "document_type");
CREATE INDEX "customer_documents_uploaded_at_idx" ON "customer_documents"("uploaded_at");

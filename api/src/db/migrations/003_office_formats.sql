-- Phase 2 : CV Word (.docx), OpenDocument (.odt) et RTF.
ALTER TABLE document DROP CONSTRAINT IF EXISTS document_format_check;
ALTER TABLE document ADD CONSTRAINT document_format_check CHECK (format IN ('pdf', 'text', 'docx', 'odt', 'rtf'));

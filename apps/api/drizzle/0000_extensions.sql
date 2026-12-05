-- Extensões necessárias antes das tabelas (citext em organizations.slug; btree_gist na constraint de exclusão).
-- Ambas são "trusted": o dono do banco (barber_migrator) pode criá-las sem superusuário.
CREATE EXTENSION IF NOT EXISTS citext;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS btree_gist;

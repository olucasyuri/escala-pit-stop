# Escala 5×2 — Call Center & Control Desk

Aplicação web em **Next.js 14 + Tailwind CSS + Supabase** pronta para deploy na **Vercel**, desenvolvida para gestão integrada de escala 5×2 e análise de capacidade horária:

- **Call Center (Tele)**: jornada padrão de **07:12 (432 min)** com pausas regulamentares **NR-17 (10-20-10 = 40 min)** + perfil **Estagiário (06:00)**.
- **Análise de Capacidade por TMA**: TMA padrão de **10 min/ligação** (ajustável em tempo real), controle de **ocupação (%)**, toggle para **descontar pausas 10-20-10**, metas editáveis hora a hora e cálculo automático de **sobra/falta** em ligações e pessoas.
- **Control Desk (08h às 18h)**: revezamento de sábados (dia inteiro) com geração automática e edição das **folgas compensatórias** na semana seguinte, alertas de cobertura e indicador de equilíbrio do rodízio.
- **Exportação CSV** compatível com Excel (UTF-8 BOM, separador `;`).

---

## 1. Configurar o Banco no Supabase

1. Crie um projeto gratuito em [supabase.com](https://supabase.com).
2. Abra **SQL Editor** no painel do Supabase.
3. Cole todo o conteúdo do arquivo [`supabase/schema.sql`](./supabase/schema.sql) e clique em **Run**.
4. Em **Settings → API**, copie:
   - `Project URL` (`NEXT_PUBLIC_SUPABASE_URL`)
   - `anon public key` (`NEXT_PUBLIC_SUPABASE_ANON_KEY`)

> **Obs.:** Se as variáveis de ambiente ainda não estiverem configuradas, o sistema abre normalmente em **Modo Local** (salvando no `localStorage` do navegador) para testes imediatos.

---

## 2. Subir no GitHub e Deploy na Vercel

```bash
git init
git add .
git commit -m "feat: escala 5x2 call center e control desk com supabase"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/SEU_REPO.git
git push -u origin main
```

Na **Vercel**:
1. Clique em **Add New → Project** e importe o repositório do GitHub.
2. Em **Environment Variables**, adicione:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. Clique em **Deploy**.
4. Ao abrir o site pela primeira vez com o Supabase conectado, clique no botão **"Popular dados iniciais no Supabase"** no topo da página para gravar os 15 operadores do Call Center e os 3 analistas do Control Desk no banco.

---

## 3. Desenvolvimento Local (opcional)

Requer Node.js 18+ instalado:

```bash
cp .env.example .env.local
# preencha NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev
```

Acesse `http://localhost:3000`.

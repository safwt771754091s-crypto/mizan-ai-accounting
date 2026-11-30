-- 0009_budgets.sql
-- الموازنة التقديرية السنوية لكل حساب: أساس مقارنة «الموازنة مقابل الفعلي».
-- إضافي بالكامل: جدول جديد فقط، ويعتمد على دوال الصلاحيات في 0004.

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  fiscal_year integer not null check (fiscal_year between 1900 and 2200),
  account_code text not null,
  amount numeric(18, 2) not null check (amount >= 0),
  note text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, fiscal_year, account_code)
);

create index if not exists budgets_company_idx
  on public.budgets (company_id, fiscal_year);

alter table public.budgets enable row level security;

-- القراءة: من يرى تقارير الشركة
drop policy if exists budgets_select on public.budgets;
create policy budgets_select on public.budgets
  for select using (public.has_permission(company_id, 'reports.view'));

-- الكتابة: من يملك journal.create (محاسب أو أعلى)
drop policy if exists budgets_insert on public.budgets;
create policy budgets_insert on public.budgets
  for insert with check (
    public.has_permission(company_id, 'journal.create')
    and created_by = auth.uid()
  );

drop policy if exists budgets_update on public.budgets;
create policy budgets_update on public.budgets
  for update using (public.has_permission(company_id, 'journal.create'))
  with check (public.has_permission(company_id, 'journal.create'));

drop policy if exists budgets_delete on public.budgets;
create policy budgets_delete on public.budgets
  for delete using (public.has_permission(company_id, 'journal.create'));

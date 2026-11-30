-- 0008_fx_rates.sql
-- أسعار إقفال العملات: تُحفظ لتكون إعادة التقييم قابلة للتكرار والمراجعة.
-- إضافي بالكامل: جدول جديد فقط، ويعتمد على دوال الصلاحيات في 0004.

create table if not exists public.fx_rates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  as_of date not null,
  rate numeric(18, 6) not null check (rate > 0),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, currency, as_of)
);

create index if not exists fx_rates_company_idx
  on public.fx_rates (company_id, as_of desc);

alter table public.fx_rates enable row level security;

-- القراءة: من يرى تقارير الشركة
drop policy if exists fx_rates_select on public.fx_rates;
create policy fx_rates_select on public.fx_rates
  for select using (public.has_permission(company_id, 'reports.view'));

-- الكتابة: من يملك journal.create (محاسب أو أعلى) — سعر الإقفال مُدخل محاسبي
drop policy if exists fx_rates_insert on public.fx_rates;
create policy fx_rates_insert on public.fx_rates
  for insert with check (
    public.has_permission(company_id, 'journal.create')
    and created_by = auth.uid()
  );

drop policy if exists fx_rates_update on public.fx_rates;
create policy fx_rates_update on public.fx_rates
  for update using (public.has_permission(company_id, 'journal.create'))
  with check (public.has_permission(company_id, 'journal.create'));

-- لا حذف: السعر يبقى أثراً للمراجعة؛ التصحيح بسعر أحدث في تاريخ لاحق
revoke delete on public.fx_rates from authenticated;
revoke delete on public.fx_rates from anon;

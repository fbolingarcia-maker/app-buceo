// Esquema de DivingSlot en D1 (SQLite): una sola fuente para el SQL (`node worker/gen-schema.mjs`)
// y para la API (tipos de columna, columnas privadas y relaciones para los `select('*, tabla(...)')`).
//
// Tipos: uuid · text · int · real · bool (0/1) · json (arrays y jsonb, texto JSON) · ts (ISO UTC «…Z») · date · time
// Columna: [nombre, tipo, opciones]  opciones: { nn, pk, def (SQL), check (SQL), ref: 'tabla(col)', onDelete, unique }

export const NOW = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
const UUID = "(lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))))"
const ENUM = (col, vals) => `${col} IN (${vals.map((v) => `'${v}'`).join(', ')})`

export const CERT_LEVELS = ['open_water', 'advanced', 'rescue', 'divemaster', 'instructor']
export const BOOKING_SOURCES = ['app', 'whatsapp', 'instagram', 'facebook', 'walk_in']
export const BOOKING_STATUSES = ['pending_payment', 'confirmed', 'cancelled_by_diver', 'cancelled_by_center']
export const TRIP_STATUSES = ['draft', 'published', 'cancelled_weather', 'completed']
export const ACTIVITIES = ['scuba', 'snorkel', 'freedive', 'try_dive']
export const NO_CERT_ACTIVITIES = ['snorkel', 'freedive', 'try_dive']

export const TABLES = {
  // ── Cuentas (sustituyen a auth.users / auth.sessions / auth.mfa_factors de Supabase) ──
  users: { internal: true, cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['email', 'text', { nn: true, unique: true }],
    ['password_hash', 'text'],                    // pbkdf2$<iter>$<salt b64>$<hash b64> o bcrypt$<hash de Supabase>
    ['email_confirmed_at', 'ts'],
    ['last_sign_in_at', 'ts'],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['user_metadata', 'json', { nn: true, def: "'{}'" }],
    ['provider', 'text', { nn: true, def: "'email'" }],
    ['google_sub', 'text', { unique: true }],     // id de la cuenta de Google (acceso con Google, google.js)
  ] },
  sessions: { internal: true, cols: [
    ['id', 'text', { pk: true }],                 // SHA-256 del token de la cookie
    ['user_id', 'uuid', { nn: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['aal', 'text', { nn: true, def: "'aal1'", check: ENUM('aal', ['aal1', 'aal2']) }],
    ['recovery', 'bool', { nn: true, def: '0' }],  // entró con el enlace de «nueva contraseña»
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['last_seen_at', 'ts', { nn: true, def: NOW }],
    ['expires_at', 'ts', { nn: true }],
    ['ua', 'text'],
  ] },
  auth_tokens: { internal: true, cols: [
    ['id', 'text', { pk: true }],                 // SHA-256 del token del email
    ['user_id', 'uuid', { nn: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['kind', 'text', { nn: true, check: ENUM('kind', ['confirm', 'recovery']) }],
    ['redirect', 'text'],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['expires_at', 'ts', { nn: true }],
    ['used_at', 'ts'],
  ] },
  mfa_factors: { internal: true, cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['user_id', 'uuid', { nn: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['secret_enc', 'text', { nn: true }],         // secreto TOTP cifrado con AES-GCM (MFA_ENC_KEY)
    ['status', 'text', { nn: true, def: "'unverified'", check: ENUM('status', ['unverified', 'verified']) }],
    ['friendly_name', 'text'],
    ['last_step', 'int', { nn: true, def: '0' }], // último intervalo TOTP usado (evita reutilizar un código)
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  confirm_codes: { internal: true, cols: [           // código de 6 cifras del email de confirmación (se escribe en la app sin salir de la reserva)
    ['user_id', 'uuid', { pk: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['code_hash', 'text', { nn: true }],         // SHA-256 de user_id + código
    ['sent_at', 'ts', { nn: true, def: NOW }],
    ['expires_at', 'ts', { nn: true }],
    ['attempts', 'int', { nn: true, def: '0' }],
  ] },
  reauth_codes: { internal: true, cols: [            // código de 6 cifras para cambiar la contraseña (como reauthenticate de Supabase)
    ['user_id', 'uuid', { pk: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['code_hash', 'text', { nn: true }],         // SHA-256 de user_id + código
    ['sent_at', 'ts', { nn: true, def: NOW }],
    ['expires_at', 'ts', { nn: true }],
    ['attempts', 'int', { nn: true, def: '0' }],
  ] },
  rate_limits: { internal: true, cols: [
    ['key', 'text', { pk: true }],
    ['window_start', 'int', { nn: true }],
    ['count', 'int', { nn: true, def: '0' }],
  ] },

  // ── Datos de la app (mismas columnas que en Supabase) ──
  destinations: { cols: [
    ['name', 'text', { pk: true }],
    ['province', 'text', { nn: true }],
    ['island_group', 'text', { nn: true }],
    ['lat', 'real', { nn: true }],
    ['lng', 'real', { nn: true }],
  ] },
  centers: { private: ['gcash_number', 'notes', 'review_note', 'photo_path'], cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['name', 'text', { nn: true }],
    ['area', 'text', { nn: true, def: "'Panglao'" }],
    ['phone', 'text'],
    ['gcash_number', 'text'],
    ['default_divers_per_guide', 'int', { nn: true, def: '4', check: 'default_divers_per_guide BETWEEN 1 AND 10' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['locality', 'text'],
    ['website', 'text'],
    ['source_url', 'text'],
    ['lat', 'real'],
    ['lng', 'real'],
    ['location_precision', 'text', { nn: true, def: "'zona'", check: ENUM('location_precision', ['zona', 'exacta']) }],
    ['listing_status', 'text', { nn: true, def: "'directorio'", check: ENUM('listing_status', ['directorio', 'invitado', 'socio', 'cerrado']) }],
    ['notes', 'text'],
    ['destination', 'text', { ref: 'destinations(name)', onUpdate: 'CASCADE' }],
    ['province', 'text'],
    ['languages', 'json', { nn: true, def: "'[]'" }],
    ['course_languages', 'json', { nn: true, def: "'[]'" }],
    ['verification_status', 'text', { nn: true, def: "'unverified'", check: ENUM('verification_status', ['unverified', 'pending', 'verified', 'rejected', 'suspended']) }],
    ['claims_center_id', 'uuid', { ref: 'centers(id)' }],
    ['verified_at', 'ts'],
    ['review_note', 'text'],
    ['agencies', 'json', { nn: true, def: "'[]'" }],
    ['agency_detail', 'text'],
    ['directory_check', 'text'],
    ['checked_at', 'date'],
    // Sello Green Fins (declarado por el centro; green_fins_verified lo marca la plataforma) y prácticas ecológicas
    ['green_fins', 'text', { check: ENUM('green_fins', ['member', 'certified', 'digital']) }],
    ['green_fins_verified', 'bool', { nn: true, def: '0' }],
    ['eco', 'json', { nn: true, def: "'{}'" }],
    // Foto propia del centro (worker/photos.js): ruta privada en dive-photos y versión pública para la caché (0 = sin foto)
    ['photo_path', 'text'],
    ['photo_v', 'int', { nn: true, def: '0' }],
  ] },
  center_staff: { pk: ['center_id', 'user_id'], cols: [
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['user_id', 'uuid', { nn: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['role', 'text', { nn: true, def: "'manager'", check: ENUM('role', ['owner', 'manager']) }],
  ] },
  boats: { unique: [['center_id', 'name']], cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['name', 'text', { nn: true }],
    ['capacity', 'int', { nn: true, check: 'capacity BETWEEN 1 AND 60' }],
    ['active', 'bool', { nn: true, def: '1' }],
    ['show_to_divers', 'bool', { nn: true, def: '0' }],
  ] },
  dive_sites: { unique: [['area', 'name']], checks: ['max_depth_m IS NULL OR min_depth_m IS NULL OR max_depth_m >= min_depth_m'], cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['name', 'text', { nn: true }],
    ['area', 'text', { nn: true }],
    ['min_depth_m', 'int'],
    ['max_depth_m', 'int'],
    ['recommended_min', 'text', { nn: true, def: "'open_water'", check: ENUM('recommended_min', CERT_LEVELS) }],
    ['sanctuary_fee_php', 'int', { nn: true, def: '0', check: 'sanctuary_fee_php >= 0' }],
    ['province', 'text'],
    ['highlight', 'text'],
    ['highlight_es', 'text'],
    // Posición aproximada del punto (mapa de avistamientos); el administrador la corrige desde el mapa
    ['lat', 'real', { check: 'lat IS NULL OR lat BETWEEN 4 AND 22' }],
    ['lng', 'real', { check: 'lng IS NULL OR lng BETWEEN 116 AND 128' }],
  ] },
  trips: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)' }],
    ['boat_id', 'uuid', { nn: true, ref: 'boats(id)' }],
    ['departs_at', 'ts', { nn: true }],
    ['num_dives', 'int', { nn: true, def: '3', check: 'num_dives BETWEEN 1 AND 5' }],
    ['min_level', 'text', { nn: true, def: "'open_water'", check: ENUM('min_level', CERT_LEVELS) }],
    ['price_php', 'int', { nn: true, check: 'price_php > 0' }],
    ['gear_rental_php', 'int', { nn: true, def: '0', check: 'gear_rental_php >= 0' }],
    ['guides', 'int', { nn: true, def: '1', check: 'guides BETWEEN 1 AND 15' }],
    ['divers_per_guide', 'int', { nn: true, check: 'divers_per_guide BETWEEN 1 AND 10' }],
    ['seat_override', 'int', { check: 'seat_override >= 0' }],
    ['blocked_seats', 'int', { nn: true, def: '0', check: 'blocked_seats >= 0' }],
    ['status', 'text', { nn: true, def: "'draft'", check: ENUM('status', TRIP_STATUSES) }],
    ['created_at', 'ts', { nn: true, def: NOW }],
    // Tasas de santuarios y parques marinos incluidas en el precio (suma de dive_sites.sanctuary_fee_php por plaza)
    ['include_fees', 'bool', { nn: true, def: '0' }],
    ['fees_per_diver', 'int', { check: 'fees_per_diver BETWEEN 0 AND 20000' }], // importe que pone el centro; si falta, la suma de los puntos
    // Plazas de última hora: descuento sobre el precio de la salida en las últimas 48 h
    ['last_minute_pct', 'int', { nn: true, def: '0', check: 'last_minute_pct BETWEEN 0 AND 50' }],
    ['last_minute_at', 'ts'],
    ['last_minute_notified_at', 'ts'],
    // Reserva anticipada: descuento si se reserva con más de early_days días (no se suma al de última hora: se aplica el mayor)
    ['early_pct', 'int', { nn: true, def: '0', check: 'early_pct BETWEEN 0 AND 30' }],
    ['early_days', 'int', { nn: true, def: '14', check: 'early_days BETWEEN 2 AND 90' }],
    // Cursos con su propio calendario: kind = 'course', nombre, días y nivel previo (null = sin certificación previa)
    ['kind', 'text', { nn: true, def: "'fun'", check: ENUM('kind', ['fun', 'course']) }],
    ['course_name', 'text', { check: 'length(course_name) <= 80' }],
    ['course_days', 'int', { check: 'course_days BETWEEN 1 AND 14' }],
    ['course_prereq', 'text', { check: ENUM('course_prereq', CERT_LEVELS) }],
    // Actividad (11 nov): buceo, esnórquel, apnea o bautismo. Las tres últimas no piden certificación; el esnórquel tampoco el cuestionario médico
    ['activity', 'text', { nn: true, def: "'scuba'", check: ENUM('activity', ACTIVITIES) }],
    // Cancelación por el centro (23 nov): motivo (mar u otro imprevisto) y nota opcional para los buceadores
    ['cancel_reason', 'text', { check: ENUM('cancel_reason', ['weather', 'other']) }],
    ['cancel_note', 'text', { check: 'length(cancel_note) <= 200' }],
  ] },
  trip_sites: { pk: ['trip_id', 'position'], cols: [
    ['trip_id', 'uuid', { nn: true, ref: 'trips(id)', onDelete: 'CASCADE' }],
    ['site_id', 'uuid', { nn: true, ref: 'dive_sites(id)' }],
    ['position', 'int', { nn: true, check: 'position BETWEEN 1 AND 5' }],
  ] },
  divers: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['user_id', 'uuid', { unique: true, ref: 'users(id)', onDelete: 'SET NULL' }],
    ['full_name', 'text', { nn: true }],
    ['languages', 'json', { nn: true, def: "'[]'" }],
    ['logged_dives', 'int', { check: 'logged_dives >= 0' }],
    ['seeks_buddy', 'bool', { nn: true, def: '0' }],
    ['email', 'text'],
    ['avatar_url', 'text'],
    ['auth_provider', 'text'],
    ['locale', 'text'],
    ['account_type', 'text', { nn: true, def: "'diver'", check: ENUM('account_type', ['diver', 'center']) }],
    ['country', 'text', { check: 'length(country) <= 60' }],
    ['bio', 'text', { check: 'length(bio) <= 160' }],
    ['show_on_trips', 'bool', { nn: true, def: '1' }],
    // Perfil de buceo para el centro y resultado del cuestionario médico (migración 031)
    ['wetsuit_size', 'text', { check: ENUM('wetsuit_size', ['XS', 'S', 'M', 'L', 'XL', 'XXL']) }],
    ['bcd_size', 'text', { check: ENUM('bcd_size', ['XS', 'S', 'M', 'L', 'XL', 'XXL']) }],
    ['fin_size', 'text', { check: 'length(fin_size) <= 12' }],
    ['last_dive_date', 'date'],
    ['nitrox', 'bool', { nn: true, def: '0' }],
    ['medical_done_at', 'date'],
    ['medical_result', 'text', { check: ENUM('medical_result', ['all_no', 'physician_ok']) }],
    // Valoraciones entre buddies (migración 032): el buceador decide si le pueden valorar
    ['buddy_ratings_enabled', 'bool', { nn: true, def: '0' }],
    // Alergias (opcional; solo las ve el centro de una salida reservada) y avisos de plazas de última hora por destino
    ['allergies', 'text', { check: 'length(allergies) <= 300' }],
    ['alert_destinations', 'json', { nn: true, def: "'[]'" }],
    // Seguro de buceo del propio buceador (lo ve el centro en el manifiesto). DivingSlot no vende seguros: enlaza a DAN
    ['insurance_provider', 'text', { check: 'length(insurance_provider) <= 60' }],
    ['insurance_expiry', 'date'],
    ['insurance_reminded_for', 'date'], // caducidad ya avisada por email (14 días antes)
    // Comunidad (11 nov): perfil público (se le puede seguir y sale en rankings) y método de pago preferido (pago en un toque)
    ['public_profile', 'bool', { nn: true, def: '0' }],
    ['pay_method', 'text', { check: ENUM('pay_method', ['gcash', 'paymaya', 'qrph', 'card', 'grab_pay']) }],
  ] },
  certifications: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['diver_id', 'uuid', { nn: true, ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['agency', 'text', { nn: true }],
    ['level', 'text', { nn: true, check: ENUM('level', CERT_LEVELS) }],
    ['card_number', 'text'],
    ['photo_path', 'text'],
    ['verified_by', 'uuid', { ref: 'centers(id)' }],
    ['verified_at', 'ts'],
  ] },
  bookings: { checks: [
    "(source = 'app' AND diver_id IS NOT NULL) OR (source <> 'app' AND guest_name IS NOT NULL)",
    "source = 'app' OR commission_php = 0",
  ], cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['trip_id', 'uuid', { nn: true, ref: 'trips(id)' }],
    ['diver_id', 'uuid', { ref: 'divers(id)' }],
    ['guest_name', 'text'],
    ['seats', 'int', { nn: true, check: 'seats BETWEEN 1 AND 20' }],
    ['with_gear', 'bool', { nn: true, def: '0' }],
    ['source', 'text', { nn: true, def: "'app'", check: ENUM('source', BOOKING_SOURCES) }],
    ['status', 'text', { nn: true, def: "'pending_payment'", check: ENUM('status', BOOKING_STATUSES) }],
    ['amount_php', 'int', { nn: true, def: '0', check: 'amount_php >= 0' }],
    ['commission_php', 'int', { nn: true, def: '0', check: 'commission_php >= 0' }],
    ['refund_php', 'int', { nn: true, def: '0', check: 'refund_php >= 0' }],
    ['medical_signed', 'bool', { nn: true, def: '0' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['paid_at', 'ts'],
    ['cancelled_at', 'ts'],
    ['paid_php', 'int', { nn: true, def: '0', check: 'paid_php >= 0' }],
    ['deposit_php', 'int', { nn: true, def: '0', check: 'deposit_php >= 0' }],
    ['hold_until', 'ts'],
    ['balance_paid_at', 'ts'],
    ['checked_in_at', 'ts'],
    // Canal: «direct» = llegó por el enlace del propio centro (sin comisión) · «marketplace» = lo trajo DivingSlot
    ['channel', 'text', { check: ENUM('channel', ['marketplace', 'direct']) }],
    ['fees_php', 'int', { nn: true, def: '0', check: 'fees_php >= 0' }],
    ['extras_php', 'int', { nn: true, def: '0', check: 'extras_php >= 0' }],
    ['discount_php', 'int', { nn: true, def: '0', check: 'discount_php >= 0' }],
    ['pay_on_site', 'bool', { nn: true, def: '0' }],
    ['balance_reminded_at', 'ts'], // recordatorio del día antes (hora, lugar, mar y el resto si queda algo)
    ['paperwork_reminded_at', 'ts'], // recordatorio de 3 días antes con lo que le falta (cuestionario, seguro, tallas, pago)
    // Salida cancelada por el centro (23 nov, worker/rebook.js): el buceador elige otra salida del centro o el reembolso
    ['refund_choice', 'text', { check: ENUM('refund_choice', ['pending', 'rebooking', 'rebooked', 'refund']) }],
    ['choice_until', 'ts'],
    ['rebooked_to', 'uuid'],
    ['rebooked_from', 'uuid'],
    ['moved_php', 'int', { nn: true, def: '0', check: 'moved_php >= 0' }],
    ['commission_paid_php', 'int', { nn: true, def: '0' }], // comisión + IVA ya retenidos de los pagos online (≤ commission_php + commission_vat_php)
    ['commission_vat_php', 'int', { nn: true, def: '0' }], // IVA de la comisión (app_config.commission_vat_pct), lo paga el centro
  ] },
  payments: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['booking_id', 'uuid', { nn: true, ref: 'bookings(id)' }],
    ['kind', 'text', { nn: true, check: ENUM('kind', ['deposit', 'full', 'balance']) }],
    ['method', 'text', { nn: true, check: ENUM('method', ['card', 'gcash', 'cash', 'demo']) }],
    ['amount_php', 'int', { nn: true, check: 'amount_php > 0' }],
    ['status', 'text', { nn: true, def: "'pending'", check: ENUM('status', ['pending', 'paid', 'failed', 'expired']) }],
    ['provider', 'text', { nn: true, def: "'paymongo'", check: ENUM('provider', ['paymongo', 'cash', 'demo']) }],
    ['provider_ref', 'text', { unique: true }],
    ['checkout_url', 'text'],
    ['recorded_by', 'uuid'],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['paid_at', 'ts'],
    // Detalle del método online (paymaya, qrph, grab_pay…): method solo admite card/gcash/cash/demo
    ['channel_method', 'text'],
  ] },
  // Extras que vende el centro (seguro, cursos, fotos o vídeo de la salida…)
  // Lista de espera de una salida completa: al quedar plazas se crea sola una reserva retenida 30 min para el primero
  trip_waitlist: { checks: ['seats BETWEEN 1 AND 6'], cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['trip_id', 'uuid', { nn: true, ref: 'trips(id)', onDelete: 'CASCADE' }],
    ['diver_id', 'uuid', { nn: true, ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['seats', 'int', { nn: true, def: '1' }],
    ['with_gear', 'bool', { nn: true, def: '0' }],
    ['status', 'text', { nn: true, def: "'waiting'", check: ENUM('status', ['waiting', 'offered', 'booked', 'left', 'expired']) }],
    ['booking_id', 'uuid', { ref: 'bookings(id)', onDelete: 'SET NULL' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['offered_at', 'ts'],
  ] },
  // Chat de cada salida: el centro y los buceadores con reserva activa
  trip_messages: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['trip_id', 'uuid', { nn: true, ref: 'trips(id)', onDelete: 'CASCADE' }],
    ['user_id', 'uuid', { ref: 'users(id)', onDelete: 'SET NULL' }],
    ['author', 'text', { nn: true }],
    ['is_staff', 'bool', { nn: true, def: '0' }],
    ['body', 'text', { nn: true, check: 'length(body) BETWEEN 1 AND 500' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  // Reseña del centro tras una salida (una por reserva con check-in) y respuesta del centro
  center_reviews: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['booking_id', 'uuid', { nn: true, unique: true, ref: 'bookings(id)', onDelete: 'CASCADE' }],
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['diver_id', 'uuid', { ref: 'divers(id)', onDelete: 'SET NULL' }],
    ['author', 'text', { nn: true }],
    ['rating', 'int', { nn: true, check: 'rating BETWEEN 1 AND 5' }],
    ['body', 'text', { check: 'length(body) <= 600' }],
    ['reply', 'text', { check: 'length(reply) <= 400' }],
    ['replied_at', 'ts'],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  // Bonos del centro: con N salidas reservadas en el centro dentro de valid_days días, cada salida lleva discount_pct
  center_packs: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['name', 'text', { nn: true, check: 'length(name) BETWEEN 1 AND 60' }],
    ['trips', 'int', { nn: true, check: 'trips BETWEEN 2 AND 20' }],
    ['discount_pct', 'int', { nn: true, check: 'discount_pct BETWEEN 5 AND 40' }],
    ['valid_days', 'int', { nn: true, def: '14', check: 'valid_days BETWEEN 2 AND 90' }],
    ['active', 'bool', { nn: true, def: '1' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  // Avisos en el móvil (Web Push): una suscripción por navegador
  push_subscriptions: { cols: [
    ['endpoint', 'text', { pk: true }],
    ['user_id', 'uuid', { nn: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['p256dh', 'text', { nn: true }],
    ['auth', 'text', { nn: true }],
    ['lang', 'text'],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  // Avisos de buddy ya enviados (uno por salida y buceador)
  buddy_alerts: { pk: ['trip_id', 'diver_id'], cols: [
    ['trip_id', 'uuid', { nn: true, ref: 'trips(id)', onDelete: 'CASCADE' }],
    ['diver_id', 'uuid', { nn: true, ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  center_extras: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['kind', 'text', { nn: true, def: "'other'", check: ENUM('kind', ['insurance', 'course', 'photo', 'video', 'nitrox', 'other']) }], // 'insurance' ya no se usa: los seguros no los venden los centros
    ['name', 'text', { nn: true, check: 'length(name) BETWEEN 1 AND 80' }],
    ['description', 'text', { check: 'length(description) <= 200' }],
    ['price_php', 'int', { nn: true, check: 'price_php BETWEEN 0 AND 200000' }],
    ['per_seat', 'bool', { nn: true, def: '1' }],
    ['active', 'bool', { nn: true, def: '1' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  booking_extras: { pk: ['booking_id', 'extra_id'], cols: [
    ['booking_id', 'uuid', { nn: true, ref: 'bookings(id)', onDelete: 'CASCADE' }],
    ['extra_id', 'uuid', { nn: true, ref: 'center_extras(id)' }],
    ['kind', 'text', { nn: true }],
    ['name', 'text', { nn: true }],
    ['qty', 'int', { nn: true, def: '1', check: 'qty BETWEEN 1 AND 20' }],
    ['price_php', 'int', { nn: true, check: 'price_php >= 0' }],
  ] },
  dive_logs: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['diver_id', 'uuid', { nn: true, ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['booking_id', 'uuid', { ref: 'bookings(id)', onDelete: 'SET NULL' }],
    ['center_id', 'uuid', { ref: 'centers(id)', onDelete: 'SET NULL' }],
    ['site_id', 'uuid', { ref: 'dive_sites(id)', onDelete: 'SET NULL' }],
    ['site_name', 'text'],
    ['dive_date', 'date', { nn: true }],
    ['entry_time', 'time'],
    ['max_depth_m', 'real', { check: 'max_depth_m BETWEEN 0 AND 350' }],
    ['avg_depth_m', 'real', { check: 'avg_depth_m BETWEEN 0 AND 350' }],
    ['duration_min', 'int', { check: 'duration_min BETWEEN 0 AND 600' }],
    ['water_temp_c', 'real'],
    ['visibility_m', 'int', { check: 'visibility_m BETWEEN 0 AND 100' }],
    ['gas', 'text', { nn: true, def: "'air'", check: ENUM('gas', ['air', 'nitrox', 'trimix']) }],
    ['o2_pct', 'int', { check: 'o2_pct BETWEEN 21 AND 100' }],
    ['tank_start_bar', 'int', { check: 'tank_start_bar BETWEEN 0 AND 350' }],
    ['tank_end_bar', 'int', { check: 'tank_end_bar BETWEEN 0 AND 350' }],
    ['weights_kg', 'real'],
    ['suit', 'text'],
    ['buddy', 'text'],
    ['conditions', 'text'],
    ['marine_life', 'text'],
    ['rating', 'int', { check: 'rating BETWEEN 1 AND 5' }],
    ['notes', 'text'],
    ['share_with_center', 'bool', { nn: true, def: '0' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['updated_at', 'ts', { nn: true, def: NOW }],
    // Firma del centro (el guía confirma la inmersión de una salida en la que hizo check-in): bitácora verificada
    ['signed_by_center', 'uuid'], // sin FK: dive_logs ya enlaza con centers por center_id (si no, la relación sería ambigua)
    ['signed_at', 'ts'],
    // Compartida en el muro (solo si el perfil es público)
    ['share_public', 'bool', { nn: true, def: '0' }],
  ] },
  dive_log_photos: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['log_id', 'uuid', { nn: true, ref: 'dive_logs(id)', onDelete: 'CASCADE' }],
    ['path', 'text', { nn: true }],
    ['caption', 'text'],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  // Valoraciones entre buddies (migración 032): solo por RPC; cada uno lee solo las que ha dado
  buddy_ratings: { unique: [['trip_id', 'rater_id', 'rated_id']], checks: ['rater_id <> rated_id', 'coalesce(buoyancy, air, awareness, safety, reef) IS NOT NULL'], cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['trip_id', 'uuid', { nn: true, ref: 'trips(id)', onDelete: 'CASCADE' }],
    ['rater_id', 'uuid', { nn: true, ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['rated_id', 'uuid', { nn: true, ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['buoyancy', 'int', { check: 'buoyancy BETWEEN 1 AND 5' }],
    ['air', 'int', { check: 'air BETWEEN 1 AND 5' }],
    ['awareness', 'int', { check: 'awareness BETWEEN 1 AND 5' }],
    ['safety', 'int', { check: 'safety BETWEEN 1 AND 5' }],
    ['reef', 'int', { check: 'reef BETWEEN 1 AND 5' }],
    ['dive_again', 'bool'],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  // ── Equipo del centro (11 nov): invitaciones por email, guías y guías asignados a cada salida ──
  center_invites: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['email', 'text', { nn: true }],
    ['role', 'text', { nn: true, check: ENUM('role', ['manager', 'guide']) }],
    ['token_hash', 'text', { nn: true, unique: true }],
    ['invited_by', 'uuid', { ref: 'users(id)', onDelete: 'SET NULL' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
    ['expires_at', 'ts', { nn: true }],
    ['accepted_at', 'ts'],
    ['accepted_by', 'uuid', { ref: 'users(id)', onDelete: 'SET NULL' }],
  ] },
  center_guides: { pk: ['center_id', 'user_id'], cols: [
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['user_id', 'uuid', { nn: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  trip_guides: { pk: ['trip_id', 'user_id'], cols: [
    ['trip_id', 'uuid', { nn: true, ref: 'trips(id)', onDelete: 'CASCADE' }],
    ['user_id', 'uuid', { nn: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['assigned_at', 'ts', { nn: true, def: NOW }],
  ] },
  // ── Comunidad (11 nov): seguir a buceadores y centros, avistamientos por punto de buceo ──
  follows: { pk: ['follower_id', 'target_type', 'target_id'], cols: [
    ['follower_id', 'uuid', { nn: true, ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['target_type', 'text', { nn: true, check: ENUM('target_type', ['diver', 'center']) }],
    ['target_id', 'uuid', { nn: true }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  sightings: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['site_id', 'uuid', { nn: true, ref: 'dive_sites(id)', onDelete: 'CASCADE' }],
    ['species', 'text', { nn: true, check: 'length(species) BETWEEN 2 AND 40' }],
    ['note', 'text', { check: 'length(note) <= 200' }],
    ['seen_on', 'date', { nn: true }],
    ['center_id', 'uuid', { ref: 'centers(id)', onDelete: 'SET NULL' }],
    ['diver_id', 'uuid', { ref: 'divers(id)', onDelete: 'CASCADE' }],
    ['user_id', 'uuid', { ref: 'users(id)', onDelete: 'SET NULL' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  platform_admins: { cols: [
    ['user_id', 'uuid', { pk: true, ref: 'users(id)', onDelete: 'CASCADE' }],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
  admin_audit: { cols: [
    ['id', 'int', { pk: true }],                  // INTEGER PRIMARY KEY = autoincremental en SQLite
    ['at', 'ts', { nn: true, def: NOW }],
    ['actor', 'uuid'],
    ['action', 'text', { nn: true }],
    ['target', 'uuid'],
    ['detail', 'json'],
  ] },
  app_config: { cols: [
    ['key', 'text', { pk: true }],
    ['value', 'text', { nn: true }],
  ] },
  center_verifications: { cols: [
    ['center_id', 'uuid', { pk: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['legal_name', 'text'], ['business_reg_type', 'text'], ['business_reg_number', 'text'], ['mayors_permit_number', 'text'],
    ['owner_name', 'text'], ['owner_role', 'text'], ['contact_email', 'text'], ['contact_phone', 'text'], ['address', 'text'],
    ['agency', 'text'], ['agency_number', 'text'], ['social_url', 'text'], ['years_operating', 'int'], ['notes', 'text'],
    ['submitted_at', 'ts'], ['reviewed_at', 'ts'], ['reviewed_by', 'uuid'],
    ['updated_at', 'ts', { nn: true, def: NOW }],
  ] },
  center_documents: { cols: [
    ['id', 'uuid', { pk: true, def: UUID }],
    ['center_id', 'uuid', { nn: true, ref: 'centers(id)', onDelete: 'CASCADE' }],
    ['kind', 'text', { nn: true, check: ENUM('kind', ['business_permit', 'dti_sec', 'owner_id', 'agency_cert', 'shop_photo', 'other']) }],
    ['path', 'text', { nn: true }],
    ['file_name', 'text'],
    ['created_at', 'ts', { nn: true, def: NOW }],
  ] },
}

// Una reserva ocupa plaza si está confirmada o pendiente de pago dentro de su retención (15 min o hold_until)
export const HOLDS = (b) => `(${b}.status = 'confirmed' OR (${b}.status = 'pending_payment' AND max(strftime('%Y-%m-%dT%H:%M:%fZ', ${b}.created_at, '+15 minutes'), coalesce(${b}.hold_until, '')) > ${NOW}))`
// Plazas operativas: barco, guías × buceadores por guía y tope manual
export const OPERATIVE = (t) => `max(0, min((SELECT capacity FROM boats WHERE id = ${t}.boat_id), ${t}.guides * ${t}.divers_per_guide, coalesce(${t}.seat_override, 32767)))`
const SUM_HOLD = (t, cond) => `(SELECT coalesce(sum(b.seats), 0) FROM bookings b WHERE b.trip_id = ${t}.id AND ${cond} AND ${HOLDS('b')})`
export const APP_AVAILABLE = (t) => `(CASE WHEN ${t}.status <> 'published' THEN 0 ELSE max(0, ${OPERATIVE(t)} - max(${t}.blocked_seats, ${SUM_HOLD(t, "b.source <> 'app'")}) - ${SUM_HOLD(t, "b.source = 'app'")}) END)`
export const BOOKED = (t) => SUM_HOLD(t, '1')
// Tasas de santuarios/parques por plaza de una salida (0 si la salida no las incluye): la cifra del centro o la suma de los puntos
export const FEES = (t) => `(CASE WHEN ${t}.include_fees THEN coalesce(${t}.fees_per_diver, (SELECT coalesce(sum(ds.sanctuary_fee_php), 0) FROM trip_sites ts JOIN dive_sites ds ON ds.id = ts.site_id WHERE ts.trip_id = ${t}.id)) ELSE 0 END)`
// Descuento de última hora activo: hasta 48 h antes de salir
export const EARLY = (t) => `(${t}.early_pct > 0 AND ${t}.departs_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ${t}.early_days || ' days'))`
export const LAST_MINUTE = (t) => `(${t}.last_minute_pct > 0 AND ${t}.departs_at <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+48 hours'))`

// Vistas (solo lectura)
export const VIEWS = {
  published_trips: {
    cols: [['id', 'uuid'], ['center_id', 'uuid'], ['departs_at', 'ts'], ['num_dives', 'int'], ['min_level', 'text'], ['price_php', 'int'],
      ['gear_rental_php', 'int'], ['center_name', 'text'], ['boat_name', 'text'], ['sites', 'json'], ['available_seats', 'int'],
      ['center_area', 'text'], ['center_locality', 'text'], ['center_lat', 'real'], ['center_lng', 'real'], ['booked_seats', 'int'],
      ['center_destination', 'text'], ['center_province', 'text'], ['center_languages', 'json'], ['center_agencies', 'json'], ['center_course_languages', 'json'],
      ['include_fees', 'bool'], ['fees_php', 'int'], ['last_minute_pct', 'int'], ['center_green_fins', 'text'], ['center_green_fins_verified', 'bool'],
      ['early_pct', 'int'], ['kind', 'text'], ['course_name', 'text'], ['course_days', 'int'], ['course_prereq', 'text'], ['buddy_seekers', 'json'], ['waitlist', 'int'], ['center_rating', 'real'], ['center_reviews', 'int'], ['activity', 'text'], ['center_photo_v', 'int']],
    sql: `SELECT t.id, t.center_id, t.departs_at, t.num_dives, t.min_level, t.price_php, t.gear_rental_php, c.name AS center_name,
  CASE WHEN bo.show_to_divers THEN bo.name END AS boat_name,
  (SELECT json_group_array(name) FROM (SELECT ds.name FROM trip_sites ts JOIN dive_sites ds ON ds.id = ts.site_id WHERE ts.trip_id = t.id ORDER BY ts.position)) AS sites,
  ${APP_AVAILABLE('t')} AS available_seats,
  c.area AS center_area, c.locality AS center_locality, c.lat AS center_lat, c.lng AS center_lng,
  ${BOOKED('t')} AS booked_seats,
  c.destination AS center_destination, c.province AS center_province, c.languages AS center_languages, c.agencies AS center_agencies, c.course_languages AS center_course_languages,
  t.include_fees, ${FEES('t')} AS fees_php,
  CASE WHEN ${LAST_MINUTE('t')} THEN t.last_minute_pct ELSE 0 END AS last_minute_pct,
  c.green_fins AS center_green_fins, c.green_fins_verified AS center_green_fins_verified,
  CASE WHEN ${EARLY('t')} THEN t.early_pct ELSE 0 END AS early_pct, t.kind, t.course_name, t.course_days, t.course_prereq,
  (SELECT json_group_array((SELECT ce.level FROM certifications ce WHERE ce.diver_id = d.id ORDER BY CASE ce.level WHEN 'instructor' THEN 4 WHEN 'divemaster' THEN 3 WHEN 'rescue' THEN 2 WHEN 'advanced' THEN 1 ELSE 0 END DESC LIMIT 1))
     FROM bookings b JOIN divers d ON d.id = b.diver_id WHERE b.trip_id = t.id AND ${HOLDS('b')} AND d.seeks_buddy = 1 AND d.show_on_trips = 1) AS buddy_seekers,
  (SELECT count(*) FROM trip_waitlist w WHERE w.trip_id = t.id AND w.status = 'waiting') AS waitlist,
  (SELECT round(avg(r.rating), 1) FROM center_reviews r WHERE r.center_id = c.id) AS center_rating,
  (SELECT count(*) FROM center_reviews r WHERE r.center_id = c.id) AS center_reviews,
  t.activity, c.photo_v AS center_photo_v
FROM trips t JOIN centers c ON c.id = t.center_id JOIN boats bo ON bo.id = t.boat_id
WHERE t.status = 'published' AND c.verification_status = 'verified'`,
  },
}

export const INDEXES = [
  'CREATE INDEX IF NOT EXISTS waitlist_trip ON trip_waitlist(trip_id, status, created_at)',
  "CREATE UNIQUE INDEX IF NOT EXISTS waitlist_one ON trip_waitlist(trip_id, diver_id) WHERE status IN ('waiting', 'offered')",
  'CREATE INDEX IF NOT EXISTS messages_trip ON trip_messages(trip_id, created_at)',
  'CREATE INDEX IF NOT EXISTS reviews_center ON center_reviews(center_id, created_at)',
  'CREATE INDEX IF NOT EXISTS push_user ON push_subscriptions(user_id)',
  'CREATE INDEX IF NOT EXISTS packs_center ON center_packs(center_id)',
  'CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)',
  'CREATE INDEX IF NOT EXISTS auth_tokens_user ON auth_tokens(user_id)',
  'CREATE INDEX IF NOT EXISTS mfa_user ON mfa_factors(user_id)',
  'CREATE INDEX IF NOT EXISTS centers_destination ON centers(destination)',
  'CREATE INDEX IF NOT EXISTS centers_status ON centers(verification_status, listing_status)',
  'CREATE INDEX IF NOT EXISTS staff_user ON center_staff(user_id)',
  'CREATE INDEX IF NOT EXISTS boats_center ON boats(center_id)',
  'CREATE INDEX IF NOT EXISTS trips_center_departs ON trips(center_id, departs_at)',
  'CREATE INDEX IF NOT EXISTS trips_status_departs ON trips(status, departs_at)',
  'CREATE INDEX IF NOT EXISTS trip_sites_site ON trip_sites(site_id)',
  'CREATE INDEX IF NOT EXISTS bookings_trip ON bookings(trip_id)',
  'CREATE INDEX IF NOT EXISTS bookings_diver ON bookings(diver_id)',
  'CREATE INDEX IF NOT EXISTS payments_booking ON payments(booking_id)',
  'CREATE INDEX IF NOT EXISTS certs_diver ON certifications(diver_id)',
  'CREATE INDEX IF NOT EXISTS logs_diver ON dive_logs(diver_id, dive_date)',
  'CREATE INDEX IF NOT EXISTS buddy_rated ON buddy_ratings(rated_id)',
  'CREATE INDEX IF NOT EXISTS buddy_rater ON buddy_ratings(rater_id)',
  'CREATE INDEX IF NOT EXISTS logs_center ON dive_logs(center_id)',
  'CREATE INDEX IF NOT EXISTS photos_log ON dive_log_photos(log_id)',
  'CREATE INDEX IF NOT EXISTS docs_center ON center_documents(center_id)',
  'CREATE INDEX IF NOT EXISTS audit_at ON admin_audit(at)',
  'CREATE INDEX IF NOT EXISTS extras_center ON center_extras(center_id)',
  'CREATE INDEX IF NOT EXISTS invites_center ON center_invites(center_id)',
  'CREATE INDEX IF NOT EXISTS guides_user ON center_guides(user_id)',
  'CREATE INDEX IF NOT EXISTS trip_guides_user ON trip_guides(user_id)',
  'CREATE INDEX IF NOT EXISTS follows_target ON follows(target_type, target_id)',
  'CREATE INDEX IF NOT EXISTS sightings_site ON sightings(site_id, seen_on)',
  'CREATE INDEX IF NOT EXISTS sightings_seen ON sightings(seen_on)',
  'CREATE INDEX IF NOT EXISTS logs_public ON dive_logs(share_public, created_at)',
]

// Relaciones para incrustar tablas en un select: tabla.columna → tabla(col)
export const FKS = []
for (const [t, def] of Object.entries(TABLES)) {
  for (const [c, , o = {}] of def.cols) if (o.ref) { const [, rt, rc] = o.ref.match(/^(\w+)\((\w+)\)$/); FKS.push({ from: t, col: c, to: rt, toCol: rc }) }
}

// Tipo de cada columna (tablas y vistas)
export const TYPES = {}
for (const [t, def] of [...Object.entries(TABLES), ...Object.entries(VIEWS)]) TYPES[t] = Object.fromEntries(def.cols.map(([c, ty]) => [c, ty]))
export const pkOf = (t) => TABLES[t]?.pk || [TABLES[t]?.cols.find(([, , o]) => o?.pk)?.[0]].filter(Boolean)

// SQL completo (lo usa gen-schema.mjs y las pruebas)
export function schemaSql() {
  const out = ['-- Generado por worker/gen-schema.mjs a partir de worker/schema.js. No editar a mano.', 'PRAGMA foreign_keys = ON;']
  const SQLT = { uuid: 'TEXT', text: 'TEXT', int: 'INTEGER', real: 'REAL', bool: 'INTEGER', json: 'TEXT', ts: 'TEXT', date: 'TEXT', time: 'TEXT' }
  for (const [t, def] of Object.entries(TABLES)) {
    const lines = def.cols.map(([c, ty, o = {}]) => {
      let s = `  ${c} ${SQLT[ty]}`
      if (o.pk && !def.pk) s += ' PRIMARY KEY'
      if (o.nn) s += ' NOT NULL'
      if (o.unique) s += ' UNIQUE'
      if (o.def) s += ` DEFAULT ${o.def}`
      if (o.check) s += ` CHECK (${o.check})`
      if (o.ref) s += ` REFERENCES ${o.ref}${o.onDelete ? ' ON DELETE ' + o.onDelete : ''}${o.onUpdate ? ' ON UPDATE ' + o.onUpdate : ''}`
      return s
    })
    if (def.pk) lines.push(`  PRIMARY KEY (${def.pk.join(', ')})`)
    for (const u of def.unique || []) lines.push(`  UNIQUE (${u.join(', ')})`)
    for (const c of def.checks || []) lines.push(`  CHECK (${c})`)
    out.push(`CREATE TABLE IF NOT EXISTS ${t} (\n${lines.join(',\n')}\n);`)
  }
  for (const [v, def] of Object.entries(VIEWS)) out.push(`DROP VIEW IF EXISTS ${v};\nCREATE VIEW ${v} AS\n${def.sql};`)
  out.push(...INDEXES.map((i) => i + ';'))
  out.push("INSERT OR IGNORE INTO app_config (key, value) VALUES ('payments_mode', 'demo'), ('deposit_pct', '50'), ('marketplace_fee_pct', '4.5'), ('dan_url', 'https://world.dan.org/membership-coverage/asia-pacific/'), ('dan_affiliate', '0');")
  return out.join('\n\n') + '\n'
}

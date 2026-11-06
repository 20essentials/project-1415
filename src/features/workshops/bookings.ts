import { availabilityTimeSlots, bookings, extendedBookings, services } from '@wix/bookings';
import { auth } from '@wix/essentials';

export const SITE_TIMEZONE = 'Europe/Rome';

const SERVICES_FETCH_LIMIT = 50;
const SLOTS_PAGE_LIMIT = 100;
const BOOKING_PARTICIPANTS = 1;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/;

export interface Workshop {
  id: string;
  slug: string;
  name: string;
  tagLine: string | null;
  description: string | null;
  durationMinutes: number | null;
  price: { amount: string; currency: string } | null;
  primaryResourceType: string | null;
  image: { id: string; url: string; alt: string | null } | null;
  paymentOptions: { online: boolean; inPerson: boolean };
  aliases: string[];
}

export interface WorkshopSlot {
  localStartDate: string;
  localEndDate: string;
  staffName: string | null;
  bookable: boolean;
  full: boolean;
}

export type BookingFieldTarget = 'first_name' | 'last_name' | 'email' | 'phone' | 'add_your_message';

export interface BookingFormField {
  target: BookingFieldTarget;
  labelKey: string;
  inputType: 'text' | 'email' | 'tel' | 'textarea';
  required: boolean;
}

export const BOOKING_FORM_FIELDS: BookingFormField[] = [
  { target: 'first_name', labelKey: 'services.field.first-name', inputType: 'text', required: true },
  { target: 'last_name', labelKey: 'services.field.last-name', inputType: 'text', required: true },
  { target: 'email', labelKey: 'services.field.email', inputType: 'email', required: true },
  { target: 'phone', labelKey: 'services.field.phone', inputType: 'tel', required: false },
  { target: 'add_your_message', labelKey: 'services.field.message', inputType: 'textarea', required: false },
];

export interface BookingReceipt {
  id: string;
  status: string;
  slug: string;
  serviceName: string;
  localStartDate: string;
  localEndDate: string;
}

export type WorkshopBookingCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'SLOT_UNAVAILABLE'
  | 'PAYMENT_REQUIRED';

export class WorkshopBookingError extends Error {
  constructor(
    public readonly code: WorkshopBookingCode,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopBookingError';
  }
}

interface ResolvedSlot {
  localStartDate: string;
  localEndDate: string;
  scheduleId: string | null;
  resource: { id: string; name: string | null } | null;
  bookable: boolean;
  full: boolean;
  location: { locationType: 'OWNER_BUSINESS' | 'OWNER_CUSTOM'; _id?: string; name?: string } | null;
}

const queryServicesElevated = auth.elevate(services.queryServices);
const listAvailabilityElevated = auth.elevate(availabilityTimeSlots.listAvailabilityTimeSlots);
const createBookingElevated = auth.elevate(bookings.createBooking);

export function siteToday(reference: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SITE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(reference);
}

export function isLocalDate(value: string): boolean {
  if (!LOCAL_DATE_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export async function listWorkshops(): Promise<Workshop[]> {
  try {
    const result = await queryServicesElevated().limit(SERVICES_FETCH_LIMIT).find();
    return result.items
      .filter((service) => service.type === 'APPOINTMENT' && !service.hidden)
      .map((service): Workshop | null => {
        const slug = service.mainSlug?.name;
        if (!service._id || !slug) return null;
        const constraints = service.schedule?.availabilityConstraints;
        const price =
          service.payment?.rateType === 'FIXED' ? service.payment.fixed?.price : undefined;
        // `media.mainMedia.image` is typed as string in the SDK even though the
        // REST response can carry a structured image object.
        type ServiceImage = string | { id?: string; url?: string; altText?: string } | undefined;
        const mainImage = service.media?.mainMedia?.image as ServiceImage;
        const mainImageId = typeof mainImage === 'string' ? mainImage : mainImage?.id;
        const mainImageUrl =
          typeof mainImage === 'string' ? mainImage : (mainImage?.url ?? mainImage?.id);
        const mainImageAlt =
          typeof mainImage === 'string' ? null : (mainImage?.altText ?? null);
        return {
          id: service._id,
          slug,
          name: service.name ?? slug,
          tagLine: service.tagLine ?? null,
          description: service.description ?? null,
          durationMinutes:
            constraints?.sessionDurations?.[0] ?? constraints?.durations?.[0]?.minutes ?? null,
          price:
            price?.value && price.currency ? { amount: price.value, currency: price.currency } : null,
          primaryResourceType: service.primaryResourceType ?? null,
          image:
            mainImageId && mainImageUrl
              ? { id: mainImageId, url: mainImageUrl, alt: mainImageAlt }
              : null,
          aliases: (service.supportedSlugs ?? [])
            .map((candidate) => candidate.name)
            .filter((name): name is string => Boolean(name) && name !== slug),
          // Fail-safe: missing config means no payment is confirmed possible → block OFFLINE.
          paymentOptions: {
            online: service.payment?.options?.online === true,
            inPerson: service.payment?.options?.inPerson === true,
          },
        };
      })
      .filter((workshop): workshop is Workshop => workshop !== null);
  } catch (error) {
    console.error('[bookings] services query failed:', error);
    return [];
  }
}

export async function getWorkshopBySlug(slug: string): Promise<Workshop | null> {
  const workshops = await listWorkshops();
  return (
    workshops.find((workshop) => workshop.slug === slug) ??
    workshops.find((workshop) => workshop.aliases.includes(slug)) ??
    null
  );
}

export async function getWorkshopById(id: string): Promise<Workshop | null> {
  if (!id) return null;
  const workshops = await listWorkshops();
  return workshops.find((workshop) => workshop.id === id) ?? null;
}

async function resolveAvailableSlots(workshop: Workshop, date: string): Promise<ResolvedSlot[]> {
  const response = await listAvailabilityElevated({
    serviceId: workshop.id,
    fromLocalDate: `${date}T00:00:00`,
    toLocalDate: `${date}T23:59:59`,
    timeZone: SITE_TIMEZONE,
    includeResourceTypeIds: workshop.primaryResourceType
      ? [workshop.primaryResourceType]
      : undefined,
    cursorPaging: { limit: SLOTS_PAGE_LIMIT },
  });

  return (response.timeSlots ?? [])
    .filter((slot) => slot.localStartDate && slot.localEndDate)
    .map((slot) => {
      const resource = slot.availableResources?.flatMap((group) => group.resources ?? [])[0];
      const locationType =
        slot.location?.locationType === 'CUSTOM' ? 'OWNER_CUSTOM' : 'OWNER_BUSINESS';
      return {
        localStartDate: slot.localStartDate ?? '',
        localEndDate: slot.localEndDate ?? '',
        scheduleId: slot.scheduleId ?? null,
        resource: resource?._id ? { id: resource._id, name: resource.name ?? null } : null,
        bookable: slot.bookable === true,
        full: slot.remainingCapacity === 0,
        location: {
          locationType,
          ...(slot.location?._id ? { _id: slot.location._id } : {}),
          ...(slot.location?.name ? { name: slot.location.name } : {}),
        },
      };
    });
}

export async function listWorkshopSlots(
  workshop: Workshop,
  date: string,
): Promise<WorkshopSlot[]> {
  if (!isLocalDate(date)) throw new WorkshopBookingError('INVALID_INPUT', 'Invalid date');
  const slots = await resolveAvailableSlots(workshop, date);
  return slots
    // Keep the open slots plus the sold-out ones (the waitlist card);
    // drop slots blocked only by booking policies (too late same-day, etc.).
    .filter((slot) => slot.bookable || slot.full)
    .map((slot) => ({
      localStartDate: slot.localStartDate,
      localEndDate: slot.localEndDate,
      staffName: slot.resource?.name ?? null,
      bookable: slot.bookable,
      full: slot.full,
    }));
}

// Wix phone format only accepts E.164; visitors type local numbers, so default to Italy (+39).
function normalizePhone(value: string): string {
  const compact = value.replace(/[\s().-]/g, '');
  if (compact.startsWith('+')) return compact;
  if (compact.startsWith('00')) return `+${compact.slice(2)}`;
  if (/^\d{6,15}$/.test(compact)) return `+39${compact}`;
  return compact;
}

function pickBookingValues(values: Record<string, string>): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const field of BOOKING_FORM_FIELDS) {
    const value = (values[field.target] ?? '').trim();
    const stored = value
      ? field.inputType === 'tel'
        ? normalizePhone(value)
        : value
      : '';
    if (stored) picked[field.target] = stored;
    if (field.required && !value) {
      throw new WorkshopBookingError('INVALID_INPUT', `${field.target} is required`);
    }
    if (value && field.inputType === 'email' && !EMAIL_PATTERN.test(value)) {
      throw new WorkshopBookingError('INVALID_INPUT', `${field.target} is not a valid email`);
    }
  }
  return picked;
}

export interface CreateWorkshopBookingInput {
  serviceId: string;
  localStartDate: string;
  values: Record<string, string>;
  paymentOption?: 'OFFLINE' | 'ONLINE';
}

export async function createWorkshopBooking(
  input: CreateWorkshopBookingInput,
): Promise<BookingReceipt> {
  if (!LOCAL_DATETIME_PATTERN.test(input.localStartDate)) {
    throw new WorkshopBookingError('INVALID_INPUT', 'Invalid slot start');
  }
  const values = pickBookingValues(input.values);
  const workshop = await getWorkshopById(input.serviceId);
  if (!workshop) throw new WorkshopBookingError('NOT_FOUND', 'Unknown service');

  const paymentOption = input.paymentOption === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
  if (paymentOption === 'OFFLINE' && !workshop.paymentOptions.inPerson) {
    throw new WorkshopBookingError(
      'PAYMENT_REQUIRED',
      'This service does not accept on-site payment',
    );
  }

  const date = input.localStartDate.slice(0, 10);
  const slots = await resolveAvailableSlots(workshop, date);
  const slot = slots.find((candidate) => candidate.localStartDate === input.localStartDate);
  if (!slot || !slot.scheduleId) {
    throw new WorkshopBookingError('SLOT_UNAVAILABLE', 'Slot is no longer available');
  }

  const created = await createBookingElevated(
    {
      totalParticipants: BOOKING_PARTICIPANTS,
      status: paymentOption === 'ONLINE' ? 'PENDING' : 'CONFIRMED',
      selectedPaymentOption: paymentOption,
      bookedEntity: {
        slot: {
          serviceId: workshop.id,
          scheduleId: slot.scheduleId,
          startDate: slot.localStartDate,
          endDate: slot.localEndDate,
          timezone: SITE_TIMEZONE,
          ...(slot.resource
            ? {
                resource: {
                  _id: slot.resource.id,
                  ...(slot.resource.name ? { name: slot.resource.name } : {}),
                },
              }
            : {}),
          ...(slot.location ? { location: slot.location } : {}),
        },
      },
    },
    {
      formSubmission: values,
      participantNotification: { notifyParticipants: true },
      sendSmsReminder: false,
    },
  );

  const booking = created.booking;
  if (!booking) {
    throw new Error('createWorkshopBooking: Wix returned no booking');
  }

  return {
    id: booking._id ?? '',
    status: booking.status ?? (paymentOption === 'ONLINE' ? 'PENDING' : 'CONFIRMED'),
    slug: workshop.slug,
    serviceName: workshop.name,
    localStartDate: slot.localStartDate,
    localEndDate: slot.localEndDate,
  };
}

export interface WorkshopBookingState {
  status: string | null;
  paymentStatus: string | null;
}

const queryExtendedBookingsElevated = auth.elevate(extendedBookings.queryExtendedBookings);

export async function getWorkshopBookingState(id: string): Promise<WorkshopBookingState | null> {
  try {
    const result = await queryExtendedBookingsElevated({
      filter: { id: { $eq: id } },
      cursorPaging: { limit: 1 },
    });
    const booking = result.extendedBookings?.[0]?.booking;
    if (!booking) return null;
    return { status: booking.status ?? null, paymentStatus: booking.paymentStatus ?? null };
  } catch (error) {
    console.error('[bookings] booking state query failed:', error);
    return null;
  }
}

export type WorkshopCheckoutCode = 'INVALID_INPUT' | 'CHECKOUT_UNAVAILABLE';

export class WorkshopCheckoutError extends Error {
  constructor(
    public readonly code: WorkshopCheckoutCode,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopCheckoutError';
  }
}

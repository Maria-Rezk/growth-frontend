export type UUID = string;
export type ISODate = string;

export interface ApiErrorShape {
  message: string;
  statusCode?: number;
  fieldErrors?: Record<string, string>;
  /**
   * Machine-readable reason, when the API sends one (`APPROVER_REQUIRED`,
   * `INVALID_TRANSITION`, …). Switch on this, never on `message` — the copy
   * is free to change, the code is the contract.
   */
  code?: string;
  /** Present on `INVALID_TRANSITION` / `REVIEW_ACTIONS_ONLY`: the status the task was in. */
  from?: string;
  /**
   * True when the response body was JSON — i.e. the answer came from the API
   * itself rather than from something sitting in front of it (an offline
   * tunnel, a reverse proxy, a CDN error page), which serve HTML.
   *
   * This matters for one specific decision: the admin dashboard reads a 404 as
   * "this endpoint is not built yet". An offline ngrok tunnel answers 404 with
   * an HTML page for *every* path, including endpoints that exist — so without
   * this flag a dead tunnel renders the whole dashboard as "Not available yet"
   * and hides the fact that the backend is simply unreachable.
   */
  isApiResponse?: boolean;
  /** On PREVIOUS_STAGE_OPEN / STAGES_OPEN: the stage tasks still in the way. */
  openTaskIds?: string[];
  /** On STAGES_OPEN: the post's full stages object. */
  stages?: PostStages;
  /** On ASSIGNEE_NOT_A_MEMBER / DUPLICATE_ASSIGNEE: the person the API refused. */
  userId?: string;
  /** On DUPLICATE_ASSIGNEE: the role they were listed in twice. */
  role?: string;
  /** On INVALID_TRANSITION / STEP_* codes: the step the answer is about. */
  stepOrder?: number;
  /** On STEP_ASSIGNEE_REQUIRED / NOT_IN_STEP: the people involved. */
  userIds?: string[];
}

/** Codes the sign-in endpoint adds to a 401. A wrong password has none. */
export const AuthErrorCode = {
  /** Correct password, but the account is INACTIVE or SUSPENDED. No token is issued. */
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
} as const;

/** Same rule for creating a user, accepting an invitation and resetting a password. */
export const PASSWORD_MIN_LENGTH = 12;

export const PlatformRole = {
  USER: 'USER',
  AGENCY_ADMIN: 'AGENCY_ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
} as const;
export type PlatformRole = (typeof PlatformRole)[keyof typeof PlatformRole];

/**
 * The two roles that reach the admin area. Both `AGENCY_ADMIN` and
 * `SUPER_ADMIN` see the whole agency — an admin is NOT narrowed to the clients
 * they are a member of.
 *
 * These two helpers are the only place a platform role string is compared.
 * Scattering `role === 'SUPER_ADMIN'` through components is how a capability
 * ends up half-gated when the matrix changes.
 */
export function isPlatformAdmin(role?: PlatformRole): boolean {
  return role === PlatformRole.AGENCY_ADMIN || role === PlatformRole.SUPER_ADMIN;
}

/**
 * Capabilities reserved to Super Admin: assigning platform roles, deleting a
 * client from the database, and the system health strip.
 *
 * Hiding a control is cosmetic — the API enforces the rule and answers 403.
 * Never treat a hidden button as security.
 */
export function isSuperAdmin(role?: PlatformRole): boolean {
  return role === PlatformRole.SUPER_ADMIN;
}

/** Staff of the agency, or a contact at a client. Every user carries one. */
export type UserType = 'EMPLOYEE' | 'CLIENT';

export interface User {
  id: UUID;
  email: string;
  fullName?: string;
  platformRole?: PlatformRole;
  status?: string;
  /** Older responses omit it. */
  userType?: UserType;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  accessToken: string;
  user: User;
}

export const CompanyMembershipRole = {
  ACCOUNT_MANAGER: 'ACCOUNT_MANAGER',
  /** Works alongside the account managers, with exactly their rights (backend 144564a). */
  SUPPORTER: 'SUPPORTER',
  COPYWRITER: 'COPYWRITER',
  DESIGNER: 'DESIGNER',
  /** A Designer who can also create and assign tasks — hands design work to the designers. */
  ART_DIRECTOR: 'ART_DIRECTOR',
  /** Leads the marketing side, with exactly an Art Director's rights (backend 144564a). */
  MARKETING_MANAGER: 'MARKETING_MANAGER',
  /** Cuts and finishes the videos: reels, ads, stories. Same access as a Designer. */
  VIDEO_EDITOR: 'VIDEO_EDITOR',
  /** Shoots the footage — on location, at the client, in the studio. Same access as a Designer. */
  VIDEOGRAPHER: 'VIDEOGRAPHER',
  /** Builds websites and software for clients: tasks, files and internal attachments, not post content (backend 144564a). */
  SOFTWARE_DEVELOPER: 'SOFTWARE_DEVELOPER',
  SOCIAL_MEDIA_MANAGER: 'SOCIAL_MEDIA_MANAGER',
  CLIENT_OWNER: 'CLIENT_OWNER',
  CLIENT_REVIEWER: 'CLIENT_REVIEWER',
  SALES_AGENT: 'SALES_AGENT',
} as const;
export type CompanyMembershipRole =
  (typeof CompanyMembershipRole)[keyof typeof CompanyMembershipRole];

export type MembershipStatus = 'ACTIVE' | 'INVITED' | 'SUSPENDED';

export type CompanyStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';

export interface Company {
  id: UUID;
  name: string;
  industry?: string | null;
  website?: string | null;
  phone?: string | null;
  city?: string | null;
  country?: string | null;
  status?: CompanyStatus;
  createdById?: UUID;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

export interface Membership {
  id: UUID;
  companyId: UUID;
  userId: UUID;
  /**
   * Every role this person holds on this client. One membership row still
   * covers one person per client — the roles moved inside it — so nobody
   * appears twice in a member list.
   *
   * Read this, never `role`. Read it through `membershipRoles()`, which copes
   * with a response that predates the field.
   */
  roles: CompanyMembershipRole[];
  /** @deprecated Always `roles[0]`. The API will drop it once nothing reads it. */
  role?: CompanyMembershipRole;
  status: MembershipStatus;
  invitedById?: UUID;
  createdAt?: ISODate;
  updatedAt?: ISODate;
  user?: User;
  company?: Company;
}

/**
 * One of the signed-in person's own memberships, as `GET /me/memberships`
 * returns it: ACTIVE ones only (suspended and invited are absent), with the
 * effective set of roles. The members directory's richer `Membership` is for
 * managing people and is never used to decide what the current person may do.
 * Authentication (`/auth/me`) knows nothing about these.
 */
export type SessionMembership = Pick<Membership, 'id' | 'companyId' | 'roles' | 'status'> & {
  /** The client, as the endpoint embeds it. `status` may be INACTIVE or ARCHIVED — the UI decides whether to show those. */
  company?: Pick<Company, 'id' | 'name' | 'status'>;
  createdAt?: ISODate;
};

/**
 * One row of `GET /me/memberships` as it travels: a bare array, newest first,
 * keyed by `membershipId`. Read through `parseMyMemberships`, which maps it to
 * `SessionMembership` (and still accepts the older `{ memberships }` envelope).
 */
export interface MyMembershipWire {
  membershipId: UUID;
  companyId: UUID;
  company?: Pick<Company, 'id' | 'name' | 'status'>;
  roles: CompanyMembershipRole[];
  status: MembershipStatus;
  createdAt?: ISODate;
}

export interface BrandColor {
  name: string;
  hex: string;
}

export interface BrandService {
  name: string;
  description?: string;
  priceRange?: string;
}

export interface BrandOffer {
  title: string;
  description?: string;
  validUntil?: string;
}

/*
  This previously described a completely different resource: flat strings for
  `services`, `brandColors`, `serviceAreas` and fields (`companyName`,
  `businessType`, `currentOffers`) the API does not have. Only `targetAudience`
  and `toneOfVoice` overlapped with reality.

  That mismatch is why BrandProfilePage carried three `as any` casts — the type
  was fiction, so the only way to compile was to opt out of it. Corrected to
  the shape the page actually sends and receives.
*/
export interface BrandProfile {
  id?: UUID;
  companyId?: UUID;
  brandName: string;
  industry: string;
  description: string;
  targetAudience: string;
  toneOfVoice: string;
  brandNotes?: string;
  // String arrays on the wire; the form edits them as comma-separated text.
  languages?: string[];
  serviceAreas?: string[];
  ctaPreferences?: string[];
  forbiddenWords?: string[];
  colors?: BrandColor[];
  services?: BrandService[];
  offers?: BrandOffer[];
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

/** What the client may send. Server-owned fields are not writable. */
export type BrandProfileInput = Omit<BrandProfile, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>;

export const PostStatus = {
  DRAFT: 'DRAFT',
  IN_INTERNAL_REVIEW: 'IN_INTERNAL_REVIEW',
  READY_FOR_CLIENT: 'READY_FOR_CLIENT',
  CHANGES_REQUESTED: 'CHANGES_REQUESTED',
  APPROVED: 'APPROVED',
  SCHEDULED: 'SCHEDULED',
  PUBLISHED: 'PUBLISHED',
  CANCELED: 'CANCELED',
} as const;
export type PostStatus = (typeof PostStatus)[keyof typeof PostStatus];

/**
 * The API's `ContentPlanStatus`. A new plan is DRAFT. There is no state
 * machine on the server: `PATCH /content-plans/:id` sets any of these, for
 * the roles that may edit a plan.
 */
export const ContentPlanStatus = {
  DRAFT: 'DRAFT',
  INTERNAL_REVIEW: 'INTERNAL_REVIEW',
  CLIENT_REVIEW: 'CLIENT_REVIEW',
  APPROVED: 'APPROVED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type ContentPlanStatus = (typeof ContentPlanStatus)[keyof typeof ContentPlanStatus];

export interface ContentPlan {
  id: UUID;
  companyId: UUID;
  title: string;
  month?: number;
  year?: number;
  createdAt?: ISODate;
  goal?: string;
  status?: ContentPlanStatus;
}

/** `PATCH /content-plans/:id` takes the same fields as create, all optional, plus `status`. */
export type ContentPlanInput = Partial<Pick<ContentPlan, 'title' | 'month' | 'year' | 'goal' | 'status'>>;

/** The deliverable files on a post — a different table from the generic attachments. */
export const PostAssetType = {
  DESIGN: 'DESIGN',
  REFERENCE: 'REFERENCE',
  VIDEO: 'VIDEO',
  THUMBNAIL: 'THUMBNAIL',
  DOCUMENT: 'DOCUMENT',
} as const;
export type PostAssetType = (typeof PostAssetType)[keyof typeof PostAssetType];

export interface PostAsset {
  id: UUID;
  postId: UUID;
  assetType: PostAssetType;
  label: string | null;
  uploadedById?: UUID;
  uploadedBy?: { id: UUID; fullName?: string | null } | null;
  createdAt?: ISODate;
  file: { id: UUID; originalName?: string; mimeType?: string; size?: number };
}

/** A rule is "when X happens on this client, do Y". Both sets are closed: the API refuses anything else. */
export const AutomationTriggerType = {
  POST_CHANGES_REQUESTED: 'POST_CHANGES_REQUESTED',
  LEAD_BECAME_INTERESTED: 'LEAD_BECAME_INTERESTED',
} as const;
export type AutomationTriggerType = (typeof AutomationTriggerType)[keyof typeof AutomationTriggerType];

export const AutomationActionType = {
  CREATE_POST_CHANGES_TASKS: 'CREATE_POST_CHANGES_TASKS',
  CREATE_LEAD_FOLLOW_UP_TASK: 'CREATE_LEAD_FOLLOW_UP_TASK',
} as const;
export type AutomationActionType = (typeof AutomationActionType)[keyof typeof AutomationActionType];

export interface AutomationRule {
  id: UUID;
  companyId: UUID;
  name: string;
  triggerType: AutomationTriggerType;
  actionType: AutomationActionType;
  isActive: boolean;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

export type AutomationRuleInput = Partial<Pick<AutomationRule, 'name' | 'triggerType' | 'actionType' | 'isActive'>>;

export type AutomationRunStatus = 'SUCCESS' | 'FAILED' | 'SKIPPED' | (string & {});

/** One firing of a rule: what triggered it, and whether it worked. */
export interface AutomationRun {
  id: UUID;
  companyId: UUID;
  ruleId: UUID;
  ruleName?: string;
  status: AutomationRunStatus;
  triggerType?: string;
  actionType?: string;
  /** The record that fired it — a post or a lead. */
  entityType?: string;
  entityId?: UUID;
  error?: string | null;
  createdAt?: ISODate;
}

export interface ContentPost {
  id: UUID;
  companyId: UUID;
  contentPlanId?: UUID;
  title: string;
  caption?: string;
  visualBrief?: string;
  platform?: string;
  contentType?: string;
  status: PostStatus;
  scheduledAt?: ISODate;
  publishedUrl?: string;
  /** Set when the post is attached to a campaign. */
  campaignId?: UUID | null;
  /** Who created the post. A column on the entity, returned by the list and single reads. */
  createdById?: UUID | null;
  /** Single-post read only. `done + open.length === total`; cancelled stages count in none. */
  stages?: PostStages;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

export interface PostComment {
  id: UUID;
  postId: UUID;
  body: string;
  authorId?: UUID;
  author?: User;
  isInternal?: boolean;
  createdAt?: ISODate;
}

export interface PostApprovalLog {
  id: UUID;
  postId: UUID;
  action: string;
  actorId?: UUID;
  actor?: User;
  note?: string;
  fromStatus?: string;
  toStatus?: string;
  createdAt?: ISODate;
}

export interface StoredFile {
  id: UUID;
  companyId: UUID;
  originalName?: string;
  filename?: string;
  mimeType?: string;
  size?: number;
  url?: string;
  createdAt?: ISODate;
}

/** The five records that carry attachments. One endpoint shape serves all of them. */
export const AttachmentEntityType = {
  TASK: 'TASK',
  POST: 'POST',
  CAMPAIGN: 'CAMPAIGN',
  LEAD: 'LEAD',
  BRAND_PROFILE: 'BRAND_PROFILE',
} as const;
export type AttachmentEntityType = (typeof AttachmentEntityType)[keyof typeof AttachmentEntityType];

/** What an attachment is. Files carry a `file`; links carry a `url`; notes carry `text`. */
export const AttachmentKind = {
  FILE: 'FILE',
  LINK: 'LINK',
  TEXT: 'TEXT',
} as const;
export type AttachmentKind = (typeof AttachmentKind)[keyof typeof AttachmentKind];

/** Every attachment list item, on every parent. Check `kind` before reading `file`. */
export interface Attachment {
  id: UUID;
  kind: AttachmentKind;
  entityType: AttachmentEntityType;
  entityId: UUID;
  label: string | null;
  /** Set for LINK, else null. */
  url: string | null;
  /** Set for TEXT, else null. */
  text: string | null;
  uploadedById: UUID;
  uploadedBy?: { id: UUID; fullName?: string | null } | null;
  createdAt?: ISODate;
  /** Null for LINK and TEXT. */
  file: {
    id: UUID;
    originalName?: string;
    mimeType?: string;
    size?: number;
  } | null;
}

/** What may be sent to add one attachment: exactly one of the three. */
export type AttachmentInput =
  | { fileId: UUID; label?: string }
  | { url: string; label?: string }
  | { text: string; label?: string };

/** The pending links and notes sent with a create form, beside `attachmentFileIds`. */
export interface PendingLink {
  url: string;
  label?: string;
}
export interface PendingText {
  text: string;
  label?: string;
}

export const AttachmentErrorCode = {
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  ATTACHMENT_LIMIT: 'ATTACHMENT_LIMIT',
  ATTACHMENT_PAYLOAD_INVALID: 'ATTACHMENT_PAYLOAD_INVALID',
} as const;

/** Mirrors the API: a link is at most 2,048 characters, a note 1–5,000, a label 180. */
export const ATTACHMENT_URL_MAX = 2048;
export const ATTACHMENT_TEXT_MAX = 5000;
export const ATTACHMENT_LABEL_MAX = 180;
/**
 * Whether the API this build talks to saves a Windows drive or network path
 * as a link.
 *
 * Backend `task-draft` 5b962b8 (30 Nov 2026) accepts them on both the
 * attachment POST and `attachmentLinks` at create (`@IsAttachmentLink`). An
 * older API refuses them with a 400, so this is set per environment, and only
 * once the API there runs 5b962b8 or later: `VITE_ATTACHMENT_LINK_PATHS=true`.
 * Unset or anything else is off — the form then says a path cannot be saved
 * yet instead of failing on save. Saved paths are shown either way.
 */
export const ATTACHMENT_LINK_PATHS_ACCEPTED: boolean = import.meta.env.VITE_ATTACHMENT_LINK_PATHS === 'true';

/** Mirrors the API: 25MB per file, 20 attachments per record, 20 ids on a create. */
export const ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;

/** What the upload picker accepts — the API refuses anything else at upload. */
export const ATTACHMENT_ACCEPT = [
  'image/*',
  '.pdf',
  '.doc,.docx,.xls,.xlsx,.ppt,.pptx',
  '.csv,.txt',
  '.mp4,.mov',
  '.zip',
].join(',');
export const ATTACHMENTS_PER_RECORD = 20;

/** Post stages: tasks on the post with a `sequence`. Only on the single-post read. */
export interface PostStages {
  total: number;
  done: number;
  open: Array<{ taskId: UUID; title: string; sequence: number; status: TaskStatus }>;
}

export const PostReviewErrorCode = {
  STAGES_OPEN: 'STAGES_OPEN',
} as const;
export const LeadSource = {
  INSTAGRAM: 'INSTAGRAM',
  FACEBOOK: 'FACEBOOK',
  TIKTOK: 'TIKTOK',
  WHATSAPP: 'WHATSAPP',
  WEBSITE: 'WEBSITE',
  LINKEDIN: 'LINKEDIN',
  MANUAL: 'MANUAL',
  REFERRAL: 'REFERRAL',
  OTHER: 'OTHER',
} as const;
export type LeadSource = (typeof LeadSource)[keyof typeof LeadSource];

export const LeadStatus = {
  NEW: 'NEW',
  CONTACTED: 'CONTACTED',
  INTERESTED: 'INTERESTED',
  WAITING_DECISION: 'WAITING_DECISION',
  WON: 'WON',
  LOST: 'LOST',
  FOLLOW_UP_LATER: 'FOLLOW_UP_LATER',
} as const;
export type LeadStatus = (typeof LeadStatus)[keyof typeof LeadStatus];

/** Why a lead was lost. Only accepted with `status: LOST`; cleared when the lead leaves LOST. */
export const LostReason = {
  PRICE: 'PRICE',
  TIMING: 'TIMING',
  WENT_ELSEWHERE: 'WENT_ELSEWHERE',
  NO_RESPONSE: 'NO_RESPONSE',
  NOT_A_FIT: 'NOT_A_FIT',
  OTHER: 'OTHER',
} as const;
export type LostReason = (typeof LostReason)[keyof typeof LostReason];

export interface Lead {
  id: UUID;
  companyId: UUID;
  name: string;
  email?: string;
  phone?: string;
  /** A LeadSource value. The API uses the same enum set (see docs/backend-contract-audit.md). */
  source?: LeadSource;
  interestedService?: string;
  notes?: string;
  nextFollowUpAt?: ISODate;
  status: LeadStatus;
  /** Set only while the lead is LOST. */
  lostReason?: LostReason | null;
  /** Set only while the lead is WON. The API may send it as a decimal string. */
  dealValue?: number | string | null;
  assignedToId?: UUID;
  assignedTo?: User;
  /** Set when the lead is attached to a campaign. */
  campaignId?: UUID | null;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

export interface LeadNote {
  id: UUID;
  leadId: UUID;
  body: string;
  authorId?: UUID;
  author?: User;
  createdAt?: ISODate;
}

export interface LeadStatusHistory {
  id: UUID;
  leadId: UUID;
  fromStatus?: LeadStatus;
  toStatus: LeadStatus;
  changedById?: UUID;
  changedBy?: User;
  note?: string;
  createdAt?: ISODate;
}

export const TaskStatus = {
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  IN_REVIEW: 'IN_REVIEW',
  BLOCKED: 'BLOCKED',
  DONE: 'DONE',
  CANCELED: 'CANCELED',
} as const;
export type TaskStatus = (typeof TaskStatus)[keyof typeof TaskStatus];

export const TaskPriority = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  URGENT: 'URGENT',
} as const;
export type TaskPriority = (typeof TaskPriority)[keyof typeof TaskPriority];

/**
 * What kind of work a task is. A task carries one or more (`taskTypes`);
 * `OTHER` is the free-text one and travels with `customTaskType`.
 *
 * The same keys name the responsibility areas, which is how a Design task
 * finds the Design area, its approver and its supervisor.
 */
export const TaskType = {
  PLAN: 'PLAN',
  DESIGN: 'DESIGN',
  CAPTIONS: 'CAPTIONS',
  REELS: 'REELS',
  PHOTO_SHOOT: 'PHOTO_SHOOT',
  IT: 'IT',
  OPERATIONS: 'OPERATIONS',
  PR: 'PR',
  OTHER: 'OTHER',
} as const;
export type TaskType = (typeof TaskType)[keyof typeof TaskType];

/**
 * The part somebody plays on one task — separate from their roles on the
 * client, which is why CONTENT_CREATOR is here though no company role backs
 * it. Any active member of the client may be given any of them.
 */
export const TaskAssigneeRole = {
  ACCOUNT_MANAGER: 'ACCOUNT_MANAGER',
  SUPPORTER: 'SUPPORTER',
  MARKETING_MANAGER: 'MARKETING_MANAGER',
  ART_DIRECTOR: 'ART_DIRECTOR',
  DESIGNER: 'DESIGNER',
  VIDEO_EDITOR: 'VIDEO_EDITOR',
  VIDEOGRAPHER: 'VIDEOGRAPHER',
  SOFTWARE_DEVELOPER: 'SOFTWARE_DEVELOPER',
  COPYWRITER: 'COPYWRITER',
  CONTENT_CREATOR: 'CONTENT_CREATOR',
  SOCIAL_MEDIA_MANAGER: 'SOCIAL_MEDIA_MANAGER',
  SALES_AGENT: 'SALES_AGENT',
} as const;
export type TaskAssigneeRole = (typeof TaskAssigneeRole)[keyof typeof TaskAssigneeRole];

/**
 * Where one person's part, or one step, of a task's flow stands. At most one
 * step is TODO, IN_PROGRESS or IN_REVIEW at a time — the live step.
 */
export const TaskStepStatus = {
  /** Not reached: nobody on it has been told yet. */
  PENDING: 'PENDING',
  /** Reached; this person (or, on a step, anybody) has not started. */
  TODO: 'TODO',
  /** Working. On a step: at least one person started or submitted. */
  IN_PROGRESS: 'IN_PROGRESS',
  /**
   * A person handed their part in and waits for the others on the step.
   * Only on a person, never on a step, and never on a one-person step.
   */
  SUBMITTED: 'SUBMITTED',
  /** Everybody submitted; with the step's approver. */
  IN_REVIEW: 'IN_REVIEW',
  /** Finished (approved, when the step had an approver). */
  DONE: 'DONE',
} as const;
export type TaskStepStatus = (typeof TaskStepStatus)[keyof typeof TaskStepStatus];

/**
 * One person on a task's flow, in one role, on one step. Several people may
 * share a step and work on it side by side; each has their own status and
 * clock. `id` is this person's row, not the user.
 */
export interface TaskAssignee {
  id: UUID;
  userId: UUID;
  role: TaskAssigneeRole;
  /** The step this person is on, from 1. Older responses may omit it; each row is then a step of its own, in list order. */
  stepOrder?: number;
  /** This person's own status. Older responses may omit it. */
  status?: TaskStepStatus;
  user?: User | null;
  /** The step's approver — shared by everybody on the step. Null: the step is done once everybody submits. */
  approverId?: UUID | null;
  approver?: User | null;
  /** When the step reached them, or when they were added to a live step. */
  reachedAt?: ISODate | null;
  /** When their own clock started. */
  startedAt?: ISODate | null;
  /** When they handed their part in. */
  submittedAt?: ISODate | null;
  reviewedAt?: ISODate | null;
  completedAt?: ISODate | null;
  /** The approver's note, when this person was sent back. */
  reviewNote?: string | null;
  assignedById?: UUID | null;
  createdAt?: ISODate;
}

/** One step of the flow, as the API groups it in `task.steps`. */
export interface TaskStep {
  stepOrder: number;
  /** PENDING, TODO, IN_PROGRESS, IN_REVIEW or DONE — never SUBMITTED. */
  status: TaskStepStatus;
  approverId: UUID | null;
  approver?: User | null;
  reachedAt?: ISODate | null;
  completedAt?: ISODate | null;
  assigneeCount: number;
  /** People in SUBMITTED, IN_REVIEW or DONE: "1 of 2 submitted". */
  submittedCount: number;
  assignees: TaskAssignee[];
}

/**
 * What create and update send: the WHOLE list, replacing the old one. Max 20.
 * Without `stepOrder` on anybody each person is a step of their own, in the
 * order sent. Once any step has more than one person, `stepOrder` goes on
 * everybody (400 STEP_ORDER_REQUIRED otherwise); the same number is the same step.
 */
export interface TaskAssigneeInput {
  userId: UUID;
  role: TaskAssigneeRole;
  stepOrder?: number;
  /** The step's approver. One per step; on one person or on all of them. */
  approverId?: UUID;
}

/** Most people on one task the API accepts. */
export const MAX_TASK_ASSIGNEES = 20;

export interface Task {
  id: UUID;
  companyId: UUID;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** One or more kinds of work. Empty is allowed (a draft); show it as "no type". */
  taskTypes: TaskType[];
  /** What `OTHER` stands for. Null unless `taskTypes` includes OTHER. */
  customTaskType?: string | null;
  /** A draft is visible only to its author and admins, and notifies nobody until published. */
  isDraft?: boolean;
  /** First time the task moved to IN_PROGRESS. Null until work starts. */
  startedAt?: ISODate | null;
  /**
   * Who is working on it now. On a task without steps, the assignee; on a
   * flow, the live step's person (read-only — sending it on a flow is a 400).
   */
  assignedToId?: UUID | null;
  assignedTo?: User | null;
  /**
   * The flow's steps (section 3.5 of the release guide). `[]` for a task
   * without people, which runs with one assignee and one approver. Sort with
   * `sortSteps`.
   */
  assignees: TaskAssignee[];
  /** The flow grouped by step, when the API sends it. Read through `flowSteps`, which also builds it from `assignees`. */
  steps?: TaskStep[];
  /**
   * Who must approve now. On a flow, the live step's approver. On a task
   * without steps, `null` means it cannot be submitted for review —
   * the UI has to ask for a name first. Resolved from the responsibility
   * matrix at creation; changing the matrix later never rewrites it.
   */
  approverId?: UUID | null;
  approver?: User | null;
  /** When it was handed over. Age it for "waiting 2 days". Cleared on every verdict and on cancel. */
  submittedForReviewAt?: ISODate | null;
  /** The last verdict, approve or request-changes. */
  reviewedAt?: ISODate | null;
  /** The approver's last note. Shown while the doer reworks it; history is in the activity log. */
  reviewNote?: string | null;
  relatedEntityType?: string;
  relatedEntityId?: UUID;
  /**
   * Stage order on a post, 1–50. Only with `relatedEntityType: 'POST'`.
   * Submitting is blocked while a lower stage on the same post is open.
   */
  sequence?: number | null;
  dueDate?: ISODate;
  campaignId?: UUID | null;
  completedAt?: ISODate | null;
  notes?: string | null;
  createdById?: UUID;
  updatedById?: UUID;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

/**
 * Error codes the review endpoints answer with. 422s are things the user can
 * fix on the spot; 409s mean somebody else already acted — refresh, do not
 * retry.
 */
export const TaskReviewErrorCode = {
  APPROVER_REQUIRED: 'APPROVER_REQUIRED',
  REVIEW_NOTE_REQUIRED: 'REVIEW_NOTE_REQUIRED',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  REVIEW_ACTIONS_ONLY: 'REVIEW_ACTIONS_ONLY',
  /** 409 on submit: a lower-sequence stage on the same post is not DONE or CANCELED. Body carries `openTaskIds`. */
  PREVIOUS_STAGE_OPEN: 'PREVIOUS_STAGE_OPEN',
  /** 422 on create/update: `sequence` without `relatedEntityType: 'POST'`. */
  SEQUENCE_NEEDS_POST: 'SEQUENCE_NEEDS_POST',
  /** 409 on create/update: another task on the post holds that number. */
  SEQUENCE_TAKEN: 'SEQUENCE_TAKEN',
  /** 422 on create/update: OTHER ticked without `customTaskType`. */
  CUSTOM_TASK_TYPE_REQUIRED: 'CUSTOM_TASK_TYPE_REQUIRED',
  /** 422: the compatibility `taskType` field carried a value the API does not know. */
  UNKNOWN_TASK_TYPE: 'UNKNOWN_TASK_TYPE',
  /** 409 on status change / submit: the task is still a draft. */
  TASK_IS_DRAFT: 'TASK_IS_DRAFT',
  /** 409 on publish / discard: the task has already been issued. */
  NOT_A_DRAFT: 'NOT_A_DRAFT',
  /** 422 on create/update: somebody in `assignees` is not an active member of this client. Body carries `userId`. */
  ASSIGNEE_NOT_A_MEMBER: 'ASSIGNEE_NOT_A_MEMBER',
  /** 400 on create/update: the same person twice in the same role. Body carries `userId` and `role`. */
  DUPLICATE_ASSIGNEE: 'DUPLICATE_ASSIGNEE',
  /** 403: acting on a step that is not yours (not the live step's person or approver). */
  NOT_YOUR_STEP: 'NOT_YOUR_STEP',
  /** 409: a free status change on a flow. Only Start (IN_PROGRESS) and Cancel are allowed there. */
  STEP_FLOW_ONLY: 'STEP_FLOW_ONLY',
  /** 409 on update: a step that has started was changed or moved. Body lists the locked steps. */
  STEP_FLOW_STARTED: 'STEP_FLOW_STARTED',
  /** 400: `stepOrder` on some people but not all. */
  STEP_ORDER_REQUIRED: 'STEP_ORDER_REQUIRED',
  /** 400: two different approvers named on one step. Body: `stepOrder`, `approverIds`. */
  STEP_APPROVER_CONFLICT: 'STEP_APPROVER_CONFLICT',
  /** 409: an admin acted on a shared step without saying for whom. Body: `stepOrder`, `userIds`. */
  STEP_ASSIGNEE_REQUIRED: 'STEP_ASSIGNEE_REQUIRED',
  /** 422: `userIds` / `onBehalfOfUserId` names somebody not on the live step. Body: `stepOrder`, `userIds`. */
  NOT_IN_STEP: 'NOT_IN_STEP',
} as const;
export type TaskReviewErrorCode = (typeof TaskReviewErrorCode)[keyof typeof TaskReviewErrorCode];

/** Why `resolve-approver` did or did not name somebody. Drives the picker's copy. */
export type ApproverResolutionReason =
  | 'RESOLVED'
  | 'MULTIPLE_APPROVERS'
  | 'NO_APPROVER_IN_AREA'
  | 'NO_MATCHING_AREA'
  | 'UNMAPPED_TASK_TYPE';

/** One area a chosen task type found, with the people who approve there. */
export interface ApproverResolutionArea {
  taskType: TaskType;
  areaId: UUID;
  areaName: string;
  userIds: UUID[];
}

export interface ApproverResolution {
  taskTypes: TaskType[];
  /** Set only when the matrix gives exactly one person across all chosen types. */
  approverId: UUID | null;
  reason: ApproverResolutionReason;
  /** One entry per chosen type that found an area. */
  areas: ApproverResolutionArea[];
  /** Everybody holding TO_APPROVE in those areas — the choices when there are several. */
  candidateUserIds: UUID[];
}

export interface TaskComment {
  id: UUID;
  taskId: UUID;
  body: string;
  authorId?: UUID;
  author?: User;
  createdAt?: ISODate;
}

export interface TaskActivityLog {
  id: UUID;
  taskId: UUID;
  action: string;
  metadata?: Record<string, unknown>;
  createdAt?: ISODate;
}

export interface ReportMetrics {
  posts: {
    total: number;
    approved: number;
    published: number;
    readyForClient: number;
    changesRequested: number;
    byStatus: Record<string, number>;
    byPlatform: Record<string, number>;
    byContentType: Record<string, number>;
  };
  leads: {
    total: number;
    won: number;
    lost: number;
    activePipeline: number;
    conversionRate: number;
    byStatus: Record<string, number>;
    bySource: Record<string, number>;
    /** Keys are LostReason values plus UNSPECIFIED (lost before the field existed, or skipped). */
    byLostReason?: Record<string, number>;
    /** Sum of dealValue on won leads. */
    wonValue?: number;
  };
}
export interface ReportOverview {
  postsTotal?: number;
  postsByStatus?: Record<string, number>;
  postsByPlatform?: Record<string, number>;
  postsByContentType?: Record<string, number>;
  leadsTotal?: number;
  leadsByStatus?: Record<string, number>;
  leadsBySource?: Record<string, number>;
  /** LostReason values plus UNSPECIFIED. */
  leadsByLostReason?: Record<string, number>;
  /** Sum of dealValue on won leads. */
  wonValue?: number;
  conversionRate?: number;
  recommendations?: string[];
}

export type ReportStatus = 'GENERATED' | 'DRAFT';

export interface Report {
  id: UUID;
  companyId: UUID;
  month: number;
  year: number;
  title?: string;
  summary?: string;
  metrics?: ReportMetrics;
  recommendations?: string[];
  notes?: string;
  status?: ReportStatus;
  createdById?: UUID;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

/** Answer to POST .../share. `url` is only ever present on the call that minted it. */
export interface ReportShareResult {
  url: string | null;
  created: boolean;
  expiresAt: ISODate;
  createdAt: ISODate;
}

export type ReportShareStatus =
  | { active: false }
  | { active: true; expiresAt: ISODate; createdAt: ISODate; createdById?: UUID; lastViewedAt?: ISODate | null; viewCount: number };

/** GET /public/reports/:token — no auth. Agency notes and author deliberately left out. */
export interface PublicReport extends Omit<Report, 'notes' | 'createdById'> {
  company: { name: string };
  sharedUntil: ISODate;
}
export const CampaignObjective = {
  AWARENESS: 'AWARENESS',
  ENGAGEMENT: 'ENGAGEMENT',
  LEADS: 'LEADS',
  SALES: 'SALES',
  RETENTION: 'RETENTION',
  LAUNCH: 'LAUNCH',
} as const;
export type CampaignObjective = (typeof CampaignObjective)[keyof typeof CampaignObjective];

// DRAFT and ACTIVE are confirmed from the live API. The rest are assumed
// defaults — adjust if the backend rejects one on status update.
export const CampaignStatus = {
  DRAFT: 'DRAFT',
  ACTIVE: 'ACTIVE',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  CANCELED: 'CANCELED',
} as const;
export type CampaignStatus = (typeof CampaignStatus)[keyof typeof CampaignStatus];

export interface Campaign {
  id: UUID;
  companyId: UUID;
  name: string;
  objective: CampaignObjective;
  status: CampaignStatus;
  description?: string;
  startDate?: ISODate;
  endDate?: ISODate;
  // The API returns budget as a string (e.g. "750.00") even though create
  // sends a number. Keep it string here and parse for display when needed.
  budget?: string;
  currency?: string;
  targetAudience?: string;
  notes?: string;
  createdById?: UUID;
  updatedById?: UUID;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

export interface CampaignMetrics {
  posts: {
    total: number;
    byStatus: Record<string, number>;
  };
  leads: {
    total: number;
    byStatus: Record<string, number>;
    won: number;
    conversionRate: number;
  };
  tasks: {
    total: number;
    byStatus: Record<string, number>;
  };
}

// GET /campaigns/:campaignId/overview returns { campaign, metrics }.
export interface CampaignOverview {
  campaign: Campaign;
  metrics: CampaignMetrics;
}

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'CANCELED';

/**
 * Roles offered on the invitation form (`POST /companies/:companyId/invitations`).
 *
 * Narrower than `CompanyMembershipRole` on purpose: an invitation is for
 * somebody new, so the picker keeps to the roles the product invites people
 * in as. Only add a role the invitation's database enum
 * (`company_invitations_role_enum`) carries — anything else is a 500 on save.
 * VIDEO_EDITOR and VIDEOGRAPHER are in it from backend 5b962b8 (migration
 * 1790600000000-AddVideoRoles); SUPPORTER, MARKETING_MANAGER and
 * SOFTWARE_DEVELOPER from 144564a (migration 1790700000000). Both backend
 * guides of 30 Nov 2026 ask for them on the invitation form.
 *
 * Note this is *not* the same set as the member role-change endpoint
 * (`PATCH /companies/:companyId/members/:membershipId`), which can move an
 * existing member to any role.
 */
export const INVITABLE_ROLES = [
  CompanyMembershipRole.SUPPORTER,
  CompanyMembershipRole.ART_DIRECTOR,
  CompanyMembershipRole.MARKETING_MANAGER,
  CompanyMembershipRole.VIDEO_EDITOR,
  CompanyMembershipRole.VIDEOGRAPHER,
  CompanyMembershipRole.SOFTWARE_DEVELOPER,
  CompanyMembershipRole.CLIENT_REVIEWER,
  CompanyMembershipRole.SALES_AGENT,
] as const;

export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export interface Invitation {
  id: UUID;
  companyId: UUID;
  email: string;
  fullName?: string;
  /** Present only where the backend supports inviting with several roles. */
  roles?: CompanyMembershipRole[];
  role: CompanyMembershipRole;
  status: InvitationStatus;
  invitedById?: UUID;
  acceptedById?: UUID | null;
  acceptedAt?: ISODate | null;
  // The live API does NOT return the raw token on the invitation object.
  // It is returned once on the create response as `invitationToken`
  // (see InvitationCreateResult). Kept optional for demo data only.
  token?: string;
  expiresAt?: ISODate;
  createdAt?: ISODate;
  updatedAt?: ISODate;
}

export interface InvitationCreateResult {
  invitation: Invitation;
  invitationToken: string;
  acceptPath: string;
}
export interface AcceptInvitationResult {
  user: User;
  membership: Membership;
}
export type NotificationType =
  | 'TASK_ASSIGNED'
  | 'TASK_STATUS_CHANGED'
  | 'TASK_COMMENTED'
  | 'TASK_SUBMITTED_FOR_REVIEW'
  | 'TASK_APPROVED'
  | 'TASK_CHANGES_REQUESTED'
  /** First time a task moves to IN_PROGRESS. Goes to the supervisor, or the approver when nobody supervises. */
  | 'TASK_STARTED'
  /** Ageing nudges (backend digest): a review has waited a day on the approver, two days escalates to the Account Manager. */
  | 'REVIEW_WAITING_24H'
  | 'REVIEW_WAITING_48H'
  | 'POST_SUBMITTED_TO_CLIENT'
  | 'POST_CHANGES_REQUESTED'
  | 'POST_APPROVED'
  | 'POST_PUBLISHED'
  | 'POST_COMMENTED'
  | 'POST_REJECTED'
  | 'LEAD_ASSIGNED'
  | 'LEAD_STATUS_CHANGED'
  | 'LEAD_NOTE_ADDED'
  | 'INVITATION_CREATED'
  | 'INVITATION_ACCEPTED'
  | 'REPORT_CREATED';

export interface AppNotification {
  id: UUID;
  type: NotificationType;
  title?: string;
  message?: string;
  readAt?: ISODate | null;
  relatedEntityType?: string;
  relatedEntityId?: UUID;
  /** Newer notifications name the target as `entityType` / `entityId`; the service folds both spellings into the `related*` pair. */
  entityType?: string;
  entityId?: UUID;
  metadata?: Record<string, unknown>;
  /** The client the target belongs to, when the API sends it. Opening the target switches to it. */
  companyId?: UUID;
  createdAt?: ISODate;
  /** Whose action produced it. Null for reminders and older notifications. */
  actorUserId?: UUID | null;
  actionBy?: NotificationPerson | null;
  /** Who created the task. Null when not about a task. */
  createdBy?: NotificationPerson | null;
  /** Who has the task NOW: on a flow, the first person on the live step still working. */
  assignedTo?: NotificationPerson | null;
  /** Everybody on the live step NOW, each with their own role and status. */
  currentAssignees?: NotificationAssignee[];
  /** The task as it is NOW. Null when not about a task, or the task is gone. */
  task?: { id: UUID; title: string; status: TaskStatus } | null;
}

export interface NotificationPerson {
  id: UUID;
  fullName?: string | null;
}

export interface NotificationAssignee extends NotificationPerson {
  role?: string | null;
  status?: string | null;
  stepOrder?: number | null;
}

/** GET/PUT /me/notification-preferences. PUT replaces the whole object — a missing key means off. */
export interface NotificationPreferences {
  mutedTypes: NotificationType[];
  emailDigest: boolean;
}

export interface ListParams {
  status?: string;
  priority?: string;
  /** Filters on `taskTypes` — sent to the API as `?taskType=`. */
  type?: string;
  source?: string;
  assignedToId?: string;
  search?: string;
  /** The caller's own drafts only. */
  drafts?: boolean;
}
// ===========================================================================
// APPEND TO: src/types/domain.ts
// Responsibilities (RACI matrix) — mirrors the backend contract exactly.
// ===========================================================================

export type ResponsibilityType =
  | 'TO_MANAGE'
  | 'TO_SUPPORT'
  | 'TO_FOLLOW_UP'
  | 'TO_BE_HELD_RESPONSIBLE'
  | 'TO_APPROVE'
  | 'TO_WORK_ON'
  | 'TO_CONSULT'
  | 'TO_COORDINATE'
  | 'TO_BE_INFORMED'
  | 'TO_SUPERVISE'
  | 'OTHER';

export const RESPONSIBILITY_TYPE_LABELS: Record<ResponsibilityType, string> = {
  TO_MANAGE: 'To Manage',
  TO_SUPPORT: 'To Support',
  TO_FOLLOW_UP: 'To Follow-Up',
  TO_BE_HELD_RESPONSIBLE: 'To Be Held Responsible',
  TO_APPROVE: 'To Approve',
  TO_WORK_ON: 'To Work On',
  TO_CONSULT: 'To Consult',
  TO_COORDINATE: 'To Coordinate',
  TO_BE_INFORMED: 'To Be Informed',
  TO_SUPERVISE: 'To Supervise',
  OTHER: 'Other',
};

/**
 * The keys a responsibility area can carry — the same as the task types, minus
 * `OTHER`. A Design task finds the Design area by this key, and that is how the
 * approver and the supervisor are found. `OTHER` is not a key: an area created
 * as "Other" is stored with no key and a name of the user's own.
 */
export const AREA_KEYS = ['PLAN', 'DESIGN', 'CAPTIONS', 'REELS', 'PHOTO_SHOOT', 'IT', 'OPERATIONS', 'PR'] as const;
export type AreaKey = (typeof AREA_KEYS)[number];

/** `GET /responsibility-areas/options` — builds the area-name dropdown. */
export interface ResponsibilityAreaOption {
  /** An area key, or `OTHER`. */
  key: AreaKey | 'OTHER';
  name: string;
  nameAr: string;
  /** An area can exist once per client; disable the option when true. */
  inUse: boolean;
  areaId: UUID | null;
  /** True for `OTHER`: the user types the name. */
  custom: boolean;
}

export interface ResponsibilityArea {
  id: UUID;
  companyId: UUID;
  name: string;
  /** Optional, upper-cased, unique per client. Null means "match by name only". */
  areaKey?: AreaKey | string | null;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdById: UUID | null;
  updatedById: UUID | null;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface ResponsibilityAreaPayload {
  /** Required with `OTHER`; leave out with a listed area — the list names it. */
  name?: string;
  /** One of the listed keys, or `OTHER` for a name of your own. */
  areaKey?: AreaKey | 'OTHER';
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface AssignmentMemberUser {
  id: UUID;
  email: string;
  fullName: string;
  platformRole: PlatformRole;
  status: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface ResponsibilityAssignment {
  id: UUID;
  companyId: UUID;
  areaId: UUID;
  memberUserId: UUID;
  type: ResponsibilityType;
  customLabel: string | null; // set only when type === 'OTHER'
  note: string | null;
  assignedById: UUID | null;
  updatedById: UUID | null;
  createdAt: ISODate;
  updatedAt: ISODate;
  area: ResponsibilityArea;
  memberUser: AssignmentMemberUser;
}

export interface AssignResponsibilityPayload {
  areaId: UUID;
  memberUserId: UUID;
  type: ResponsibilityType;
  customLabel?: string; // required when type === 'OTHER' (2–120)
  note?: string; // ≤1000
}

export interface UpdateResponsibilityPayload {
  type?: ResponsibilityType;
  customLabel?: string;
  note?: string;
}

export interface BulkAssignResult {
  created: number;
  updated: number;
  total: number;
}

export interface ResponsibilityMatrixCell {
  assignmentId: UUID;
  areaId: UUID;
  memberUserId: UUID;
  type: ResponsibilityType;
  customLabel: string | null;
  note: string | null;
}

export interface ResponsibilityMatrix {
  areas: Array<{ id: UUID; name: string; sortOrder: number; areaKey?: string | null }>;
  members: Array<{
    userId: UUID;
    fullName: string;
    email: string;
    /** Every role they hold on this client. Client-side roles are excluded server-side. */
    roles?: CompanyMembershipRole[];
    /** @deprecated Always `roles[0]`. Null when the matrix predates a membership. */
    role?: CompanyMembershipRole | null;
  }>;
  cells: ResponsibilityMatrixCell[];
}

// NOTE: if `Paginated<T>` does not exist yet in domain.ts, add it once (it is
// also the shape leads.listPaged uses):
export interface Paginated<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

// ===========================================================================
// Platform employee administration (POST/GET/PATCH /users, /companies/:id/members)
// ===========================================================================

export interface EmployeeClientMembership {
  membershipId: UUID;
  companyId: UUID;
  companyName: string;
  /** Every role this employee holds on this client. */
  roles: CompanyMembershipRole[];
  /** @deprecated Always `roles[0]`. */
  role?: CompanyMembershipRole;
}

export interface Employee extends User {
  clients: EmployeeClientMembership[];
}

export interface CreateEmployeePayload {
  fullName: string;
  email: string;
  password: string;
  platformRole?: PlatformRole;
}

/**
 * Body for `PATCH /users/:userId`.
 *
 * `platformRole` is deliberately absent. It moved to its own Super-Admin-only
 * route (`PATCH /users/:userId/platform-role`), and because the API validates
 * with `forbidNonWhitelisted`, sending it here is a 400 — not a silently
 * ignored field. Role changes go through `usersService.updatePlatformRole`.
 */
export interface UpdateEmployeePayload {
  fullName?: string;
  status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  password?: string;
}
// ===========================================================================
// Admin & Super Admin operations dashboard
// Companion to "Frontend Integration Guide — Admin & Super Admin Dashboard"
// (25 August 2026, revision 2 of the backend task list).
//
// Endpoints marked SPEC in that guide are not built yet and answer 404. The
// service layer turns that 404 into `null` rather than an error — see
// `services/adminDashboard.ts` — so a widget can render "Not available yet"
// instead of a failure. Every type below is therefore reached as `T | null`.
// ===========================================================================

export type Severity = 'INFO' | 'WARNING' | 'CRITICAL';
export type SlaState = 'NORMAL' | 'WARNING' | 'CRITICAL';

/** Shared query parameters accepted by every `/admin/dashboard/*` endpoint. */
export interface DashboardFilters {
  from?: string;
  to?: string;
  clientId?: UUID;
  employeeId?: UUID;
  status?: string;
  priority?: string;
  page?: number;
  limit?: number;
  /** `/dashboard/content-plans` only. */
  month?: number;
  /** `/dashboard/content-plans` only. */
  year?: number;
  /** `/dashboard/activity` only. */
  userId?: UUID;
  /** `/dashboard/activity` only. */
  entityType?: string;
}

/**
 * Pagination envelope returned by every admin list endpoint.
 *
 * Deliberately *not* `Paginated<T>` above: that one is the client-workspace
 * shape (`{ total, limit, offset }`). Same idea, different keys — reusing one
 * for the other silently reads `undefined` for every page control.
 */
export interface PageEnvelope<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

/** `{ id, name }` — the shape the dashboard uses for every entity reference. */
export interface Ref {
  id: UUID;
  name: string;
}

export interface AdminOverview {
  activeClients: number;
  activeEmployees: number;
  dueToday: number;
  overdue: number;
  blockedTasks: number;
  waitingClientApproval: number;
  leadFollowUpsToday: number;
  overdueLeadFollowUps: number;
  publishedToday: number;
}

/**
 * `type` is an OPEN set — the backend adds new ones as it grows. Never
 * `switch` on it without a default; see `attentionMeta.tsx`, which falls back
 * to a generic row rather than dropping an item it does not recognise.
 */
export interface AttentionItem {
  type: string;
  severity: Severity;
  client: Ref;
  entityId: UUID;
  title: string;
  owner: Ref | null;
  dueAt: ISODate | null;
  waitingSince: ISODate | null;
  ageMinutes: number;
}

export interface ContentPipeline {
  byStatus: Record<string, number>;
  publishedToday: number;
  scheduledToday: number;
  awaitingClientAction: number;
  changesRequested: number;
  /** SCHEDULED with `scheduledAt <= now` — needs a human to press publish. */
  publishingDue: number;
  averageApprovalWaitHours: number;
}

export interface ApprovalsClientRow {
  clientId: UUID;
  clientName: string;
  waiting: number;
  oldestWaitingHours: number;
  changesRequested: number;
  slaState: SlaState;
}

export interface ApprovalsSummary {
  waiting: number;
  overThreshold: number;
  averageWaitHours: number;
  approvedToday: number;
  rejectedToday: number;
  oldestWaiting: {
    postId: UUID;
    title: string;
    clientId: UUID;
    clientName: string;
    waitingHours: number;
    slaState: SlaState;
  } | null;
  clients: ApprovalsClientRow[];
}

export interface InternalApprovalByApproverRow {
  userId: UUID;
  fullName: string;
  count: number;
  oldestWaitingHours: number;
  approverIsInactive: boolean;
}

export interface TaskHealth {
  openTotal: number;
  byStatus: Record<string, number>;
  dueToday: number;
  overdue: number;
  urgent: number;
  highPriority: number;
  unassigned: number;
  completedToday: number;
  /*
    Internal (agency-side) approval gates. Optional because a backend that
    predates the task approval flow omits them; the widget then renders the
    section as not available rather than as zeros.
  */
  /** Every task currently in review. */
  waitingInternalApproval?: number;
  /** Mean age of open reviews. */
  averageInternalApprovalWaitHours?: number;
  /** Longest wait first. Honours client and priority filters, ignores the employee filter. */
  internalApprovalByApprover?: InternalApprovalByApproverRow[];
  /** In review with nobody named — every pre-release review lands here, nothing was backfilled. */
  internalApprovalWithoutApprover?: number;
  /** Waiting on somebody who has been deactivated. */
  internalApprovalWithInactiveApprover?: number;
}

export interface TeamWorkloadRow {
  employeeId: UUID;
  name: string;
  clients: number;
  openTasks: number;
  dueToday: number;
  overdue: number;
  blocked: number;
  inReview: number;
  urgent: number;
}

export interface LeadsSummary {
  byStatus: Record<string, number>;
  newToday: number;
  followUpsToday: number;
  overdueFollowUps: number;
  wonThisMonth: number;
  lostThisMonth: number;
  /** A ratio (0.21), not a percentage. Format it; never recompute it. */
  conversionRate: number;
}

export interface OverdueLeadRow {
  leadId: UUID;
  leadName: string;
  client: Ref;
  assignedTo: Ref | null;
  status: LeadStatus;
  followUpDate: ISODate;
  overdueHours: number;
  overdueDays: number;
}

export interface ActiveCampaignRow {
  campaignId: UUID;
  name: string;
  client: Ref;
  objective: string;
  startDate: ISODate;
  endDate: ISODate;
  tasks: { total: number; completed: number };
  posts: { total: number; published: number };
  leads: { total: number; won: number };
}

export interface CampaignsSummary {
  counts: {
    active: number;
    draft: number;
    paused: number;
    completed: number;
    endingSoon: number;
    withOverdueTasks: number;
  };
  active: ActiveCampaignRow[];
}

/**
 * `MISSING` is derived server-side, not a stored status: an active client with
 * no plan for the selected month. It is the cell worth chasing, so the UI
 * treats it as a first-class status rather than an absence.
 */
export interface ContentPlanClientRow {
  clientId: UUID;
  clientName: string;
  planId: UUID | null;
  status: string;
  accountManager: Ref | null;
}

export interface ContentPlansGrid {
  month: number;
  year: number;
  byStatus: Record<string, number>;
  clients: ContentPlanClientRow[];
}

export interface ClientHealthRow {
  clientId: UUID;
  clientName: string;
  status: CompanyStatus;
  tasks: { open: number; overdue: number; blocked: number };
  content: { waitingApproval: number; changesRequested: number; scheduled: number; published: number };
  leads: { open: number; overdueFollowUps: number };
  campaigns: { active: number };
  contentPlan: { month: number; year: number; status: string };
  /**
   * Raw signals for a health score that does not exist yet. Render them; do
   * not invent a score or a colour rule from them — the Product Owner owns
   * that and it will arrive as a server value.
   */
  healthInputs: Record<string, number | string>;
}

export interface AutomationFailure {
  runId: UUID;
  ruleId: UUID;
  ruleName: string;
  client: Ref;
  trigger: string;
  action: string;
  failedAt: ISODate;
  error: string;
}

export interface AutomationsSummary {
  runsToday: number;
  successfulRuns: number;
  failedRuns: number;
  activeRules: number;
  inactiveRules: number;
  lastFailedRuns: AutomationFailure[];
}

export interface ActivityItem {
  id: UUID;
  action: string;
  actor: Ref | null;
  /**
   * A snapshot, not a live reference — a deleted client still shows its name
   * here. Render the name, never a link into a workspace that may be gone.
   */
  client: Ref | null;
  entityType: string;
  entityId: UUID;
  metadata?: Record<string, unknown>;
  createdAt: ISODate;
}

/**
 * Open set of service names to open set of states. `UP` is not the only good
 * value — `NOT_IN_USE` and `MOCK` are expected today, so anything other than
 * `UP` must not be rendered as a failure.
 */
export type SystemHealth = Record<string, string>;

export interface DeleteClientResult {
  deleted: boolean;
  clientId: UUID;
  clientName: string;
  removed: {
    tasks: number;
    posts: number;
    leads: number;
    campaigns: number;
    memberships: number;
    files: number;
  };
}

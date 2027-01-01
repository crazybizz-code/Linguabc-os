export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      assessment_jobs: {
        Row: {
          id: string
          center_id: string
          submission_id: string
          status: Database["public"]["Enums"]["assessment_job_status"]
          attempts: number
          max_attempts: number
          run_after: string
          lease_token: string | null
          lease_until: string | null
          input_hash: string
          hold_reason: string | null
          last_error: string | null
          reserved_usd: number
          reserved_item_usd: number
          requested_by: string | null
          created_at: string
          first_claimed_at: string | null
          started_at: string | null
          finished_at: string | null
          engine_version: string | null
        }
        Insert: {
          id?: string
          center_id: string
          submission_id: string
          status?: Database["public"]["Enums"]["assessment_job_status"]
          attempts?: number
          max_attempts?: number
          run_after?: string
          lease_token?: string | null
          lease_until?: string | null
          input_hash: string
          hold_reason?: string | null
          last_error?: string | null
          reserved_usd?: number
          reserved_item_usd?: number
          requested_by?: string | null
          created_at?: string
          first_claimed_at?: string | null
          started_at?: string | null
          finished_at?: string | null
        }
        Update: {
          id?: string
          center_id?: string
          submission_id?: string
          status?: Database["public"]["Enums"]["assessment_job_status"]
          attempts?: number
          max_attempts?: number
          run_after?: string
          lease_token?: string | null
          lease_until?: string | null
          input_hash?: string
          hold_reason?: string | null
          last_error?: string | null
          reserved_usd?: number
          reserved_item_usd?: number
          requested_by?: string | null
          created_at?: string
          first_claimed_at?: string | null
          started_at?: string | null
          finished_at?: string | null
        }
        Relationships: []
      }
      submission_attempts: {
        Row: { id: string; center_id: string; submission_id: string; attempt: number; answers: Json; marks: Json; score: number | null; band: number | null; feedback: string | null; submitted_at: string | null; reviewed_by: string | null; reviewed_at: string | null; reviewed_via: Database["public"]["Enums"]["assessment_release_kind"] | null; release_id: string | null; return_note: string; returned_by: string; returned_at: string; audio_purged_at: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
      assignment_drafts: {
        Row: { id: string; center_id: string; created_by: string; title: string; source: Database["public"]["Enums"]["assignment_source"]; body: Json; created_at: string; updated_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      assignment_files: {
        Row: { center_id: string; assignment_id: string; path: string }
        Insert: never
        Update: never
        Relationships: []
      }
      submission_followups: {
        Row: { id: string; center_id: string; submission_id: string; question_id: string; prompt: string | null; spare_at: string | null; request_id: number | null; created_at: string }
        Insert: never
        Update: never
        Relationships: []
      }
      examiner_clips: {
        Row: { id: string; center_id: string; hash: string; path: string; created_at: string }
        Insert: { center_id: string; hash: string; path: string }
        Update: never
        Relationships: []
      }
      submission_assessments: {
        Row: {
          exam: Json | null
          scoring_policy: string | null
          by_criteria: boolean
          id: string
          center_id: string
          submission_id: string
          version: number
          source: string
          job_id: string | null
          based_on: string | null
          answers_hash: string
          items: Json
          feedback: string | null
          band: number | null
          objective_earned: number | null
          objective_total: number | null
          subjective_earned: number | null
          subjective_total: number | null
          objective_weight: number | null
          final_score: number | null
          flags: string[]
          model: string | null
          prompt_version: string | null
          ai_request_ids: number[]
          created_by: string | null
          created_at: string
          redacted_at: string | null
        }
        Insert: {
          exam?: Json | null
          scoring_policy?: string | null
          by_criteria?: boolean
          id?: string
          center_id: string
          submission_id: string
          version: number
          source: string
          job_id?: string | null
          based_on?: string | null
          answers_hash: string
          items?: Json
          feedback?: string | null
          band?: number | null
          objective_earned?: number | null
          objective_total?: number | null
          subjective_earned?: number | null
          subjective_total?: number | null
          objective_weight?: number | null
          final_score?: number | null
          flags?: string[]
          model?: string | null
          prompt_version?: string | null
          ai_request_ids?: number[]
          created_by?: string | null
          created_at?: string
          redacted_at?: string | null
        }
        Update: {
          exam?: Json | null
          scoring_policy?: string | null
          by_criteria?: boolean
          id?: string
          center_id?: string
          submission_id?: string
          version?: number
          source?: string
          job_id?: string | null
          based_on?: string | null
          answers_hash?: string
          items?: Json
          feedback?: string | null
          band?: number | null
          objective_earned?: number | null
          objective_total?: number | null
          subjective_earned?: number | null
          subjective_total?: number | null
          objective_weight?: number | null
          final_score?: number | null
          flags?: string[]
          model?: string | null
          prompt_version?: string | null
          ai_request_ids?: number[]
          created_by?: string | null
          created_at?: string
          redacted_at?: string | null
        }
        Relationships: []
      }
      assessment_releases: {
        Row: {
          id: string
          center_id: string
          submission_id: string
          assessment_id: string
          kind: Database["public"]["Enums"]["assessment_release_kind"]
          score: number
          band: number | null
          feedback: string | null
          released_by: string | null
          supersedes: string | null
          created_at: string
        }
        Insert: {
          id?: string
          center_id: string
          submission_id: string
          assessment_id: string
          kind: Database["public"]["Enums"]["assessment_release_kind"]
          score: number
          band?: number | null
          feedback?: string | null
          released_by?: string | null
          supersedes?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          center_id?: string
          submission_id?: string
          assessment_id?: string
          kind?: Database["public"]["Enums"]["assessment_release_kind"]
          score?: number
          band?: number | null
          feedback?: string | null
          released_by?: string | null
          supersedes?: string | null
          created_at?: string
        }
        Relationships: []
      }
      assignment_weights: {
        Row: {
          assignment_id: string
          center_id: string
          objective_weight: number | null
          updated_by: string | null
          updated_at: string
        }
        Insert: {
          assignment_id: string
          center_id: string
          objective_weight?: number | null
          updated_by?: string | null
          updated_at?: string
        }
        Update: {
          assignment_id?: string
          center_id?: string
          objective_weight?: number | null
          updated_by?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      ai_limit_defaults: {
        Row: {
          id: boolean
          default_plan_code: string | null
          reserve_usd_per_item: number
          max_attempts: number
          audio_retention_days: number | null
          text_retention_days: number | null
          minutes_per_written_review: number
          minutes_per_spoken_review: number
          platform_budget_usd: number
          updated_at: string
        }
        Insert: {
          id?: boolean
          default_plan_code?: string | null
          reserve_usd_per_item?: number
          max_attempts?: number
          audio_retention_days?: number | null
          text_retention_days?: number | null
          minutes_per_written_review?: number
          minutes_per_spoken_review?: number
          updated_at?: string
        }
        Update: {
          id?: boolean
          default_plan_code?: string | null
          reserve_usd_per_item?: number
          max_attempts?: number
          audio_retention_days?: number | null
          text_retention_days?: number | null
          minutes_per_written_review?: number
          minutes_per_spoken_review?: number
          updated_at?: string
        }
        Relationships: []
      }
      ai_plans: {
        Row: {
          features: string[]
          code: string
          name: string
          assessments_per_day: number
          assessments_per_month: number
          monthly_budget_usd: number | null
          no_budget_cap: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          features?: string[]
          code: string
          name: string
          assessments_per_day: number
          assessments_per_month: number
          monthly_budget_usd?: number | null
          no_budget_cap?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          features?: string[]
          code?: string
          name?: string
          assessments_per_day?: number
          assessments_per_month?: number
          monthly_budget_usd?: number | null
          no_budget_cap?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      ai_model_prices: {
        Row: {
          model: string
          effective_from: string
          input_usd_per_mtok: number
          output_usd_per_mtok: number
          reasoning_usd_per_mtok: number | null
          audio_usd_per_mtok: number | null
          source: string | null
          created_at: string
          created_by: string | null
        }
        Insert: {
          model: string
          effective_from?: string
          input_usd_per_mtok: number
          output_usd_per_mtok: number
          reasoning_usd_per_mtok?: number | null
          audio_usd_per_mtok?: number | null
          source?: string | null
          created_at?: string
          created_by?: string | null
        }
        Update: {
          model?: string
          effective_from?: string
          input_usd_per_mtok?: number
          output_usd_per_mtok?: number
          reasoning_usd_per_mtok?: number | null
          audio_usd_per_mtok?: number | null
          source?: string | null
          created_at?: string
          created_by?: string | null
        }
        Relationships: []
      }
      subscription_plans: {
        Row: {
          code: string
          name: string
          monthly_price: number
          student_limit: number | null
          ai_plan_code: string | null
          active: boolean
          created_at: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          code: string
          name: string
          monthly_price: number
          student_limit?: number | null
          ai_plan_code?: string | null
          active?: boolean
          created_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          code?: string
          name?: string
          monthly_price?: number
          student_limit?: number | null
          ai_plan_code?: string | null
          active?: boolean
          created_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      center_subscriptions: {
        Row: {
          center_id: string
          plan_code: string | null
          is_trial: boolean
          period_start: string
          period_end: string
          note: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          center_id: string
          plan_code?: string | null
          is_trial?: boolean
          period_start: string
          period_end: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          center_id?: string
          plan_code?: string | null
          is_trial?: boolean
          period_start?: string
          period_end?: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      subscription_payments: {
        Row: {
          id: string
          center_id: string
          plan_code: string
          amount: number
          months: number
          paid_on: string
          period_from: string | null
          period_to: string | null
          note: string | null
          corrects: string | null
          recorded_by: string
          created_at: string
        }
        Insert: {
          id?: string
          center_id: string
          plan_code: string
          amount: number
          months: number
          paid_on: string
          period_from?: string | null
          period_to?: string | null
          note?: string | null
          corrects?: string | null
          recorded_by: string
          created_at?: string
        }
        Update: {
          id?: string
          center_id?: string
          plan_code?: string
          amount?: number
          months?: number
          paid_on?: string
          period_from?: string | null
          period_to?: string | null
          note?: string | null
          corrects?: string | null
          recorded_by?: string
          created_at?: string
        }
        Relationships: []
      }
      center_ai_limits: {
        Row: {
          features: string[] | null
          valid_until: string | null
          center_id: string
          plan_code: string | null
          assessments_per_day: number | null
          assessments_per_month: number | null
          monthly_budget_usd: number | null
          no_budget_cap: boolean
          auto_release_allowed: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          features?: string[] | null
          valid_until?: string | null
          center_id: string
          plan_code?: string | null
          assessments_per_day?: number | null
          assessments_per_month?: number | null
          monthly_budget_usd?: number | null
          no_budget_cap?: boolean
          auto_release_allowed?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          features?: string[] | null
          valid_until?: string | null
          center_id?: string
          plan_code?: string | null
          assessments_per_day?: number | null
          assessments_per_month?: number | null
          monthly_budget_usd?: number | null
          no_budget_cap?: boolean
          auto_release_allowed?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      speaking_audio_purges: {
        Row: {
          submission_id: string
          center_id: string
          paths: string[]
          purged_at: string
        }
        Insert: {
          submission_id: string
          center_id: string
          paths: string[]
          purged_at?: string
        }
        Update: {
          submission_id?: string
          center_id?: string
          paths?: string[]
          purged_at?: string
        }
        Relationships: []
      }
      discount_rules: {
        Row: { id: string; center_id: string; name: string; percent: number; reason: "sibling" | "scholarship" | "loyalty" | "price_change" | "correction" | "other"; active: boolean; created_at: string }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: []
      }
      learning_units: {
        Row: { id: string; center_id: string; group_id: string; title: string; note: string | null; position: number; published_at: string | null; announced_at: string | null; created_by: string; created_at: string }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          { foreignKeyName: "learning_units_group_id_center_id_fkey"; columns: ["group_id", "center_id"]; isOneToOne: false; referencedRelation: "groups"; referencedColumns: ["id", "center_id"] },
        ]
      }
      center_library_access: {
        Row: { center_id: string; opened_at: string; opened_by: string | null }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      assignment_materials: {
        Row: { assignment_id: string; center_id: string; library_item_id: string; kind: string; title: string; body_html: string | null; body_format: string; audio_url: string | null; audio_path: string | null; transcript: Json | null; vocabulary: Json; author: string | null; source_name: string | null; source_url: string | null; licence: string | null; copied_at: string }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [{ foreignKeyName: "assignment_materials_assignment_id_center_id_fkey"; columns: ["assignment_id", "center_id"]; isOneToOne: true; referencedRelation: "assignments"; referencedColumns: ["id", "center_id"] }]
      }
      library_import_batches: {
        Row: { id: string; created_by: string | null; created_at: string; dry_run: boolean; outcome: string; total: number; created: number; updated: number; unchanged: number; refused: number; report: Json }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      library_imports: {
        Row: { external_id: string; material: string; item_id: string | null; test_id: string | null; set_id: string | null; revision: number; content_hash: string; saved_fingerprint: string; batch_id: string; imported_by: string | null; imported_at: string; reviewed_by: string | null; reviewed_at: string | null; review_note: string | null; reviewed_fingerprint: string | null }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          { foreignKeyName: "library_imports_item_id_fkey"; columns: ["item_id"]; isOneToOne: true; referencedRelation: "library_items"; referencedColumns: ["id"] },
          { foreignKeyName: "library_imports_test_id_fkey"; columns: ["test_id"]; isOneToOne: true; referencedRelation: "library_tests"; referencedColumns: ["id"] },
          { foreignKeyName: "library_imports_set_id_fkey"; columns: ["set_id"]; isOneToOne: true; referencedRelation: "library_sets"; referencedColumns: ["id"] },
        ]
      }
      library_sets: {
        Row: { id: string; kind: string; title: string; description: string; topics: string[]; skill: Database["public"]["Enums"]["skill"]; level: Database["public"]["Enums"]["cefr_level"]; course: string; mixed: boolean; content: Json; question_count: number; status: string; created_by: string | null; created_at: string; updated_at: string; published_at: string | null }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      library_set_keys: {
        Row: { set_id: string; answers: Json; transcript: string | null; staff_notes: Json }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      library_events: {
        Row: { id: number; at: string; actor: string | null; action: string; ref: string; external_id: string | null; title: string; batch_id: string | null; note: string | null }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: []
      }
      learning_materials: {
        Row: { id: string; center_id: string; unit_id: string; kind: "file" | "link" | "note" | "library"; title: string; position: number; file_path: string | null; file_name: string | null; url: string | null; body: string | null; library_item_id: string | null; created_by: string; created_at: string }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          { foreignKeyName: "learning_materials_unit_id_center_id_fkey"; columns: ["unit_id", "center_id"]; isOneToOne: false; referencedRelation: "learning_units"; referencedColumns: ["id", "center_id"] },
          { foreignKeyName: "learning_materials_library_item_id_fkey"; columns: ["library_item_id"]; isOneToOne: false; referencedRelation: "library_items"; referencedColumns: ["id"] },
        ]
      }
      learning_progress: {
        Row: { center_id: string; material_id: string; student_id: string; done_at: string }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          { foreignKeyName: "learning_progress_material_id_center_id_fkey"; columns: ["material_id", "center_id"]; isOneToOne: false; referencedRelation: "learning_materials"; referencedColumns: ["id", "center_id"] },
          { foreignKeyName: "learning_progress_student_id_center_id_fkey"; columns: ["student_id", "center_id"]; isOneToOne: false; referencedRelation: "students"; referencedColumns: ["id", "center_id"] },
        ]
      }
      live_links: {
        Row: { id: string; center_id: string; group_id: string; lesson_id: string | null; url: string | null; set_by: string; updated_at: string }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          { foreignKeyName: "live_links_group_id_center_id_fkey"; columns: ["group_id", "center_id"]; isOneToOne: false; referencedRelation: "groups"; referencedColumns: ["id", "center_id"] },
          { foreignKeyName: "live_links_lesson_id_center_id_fkey"; columns: ["lesson_id", "center_id"]; isOneToOne: false; referencedRelation: "lessons"; referencedColumns: ["id", "center_id"] },
        ]
      }
      lesson_joins: {
        Row: { center_id: string; lesson_id: string; student_id: string; first_joined_at: string; last_joined_at: string; times: number }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          { foreignKeyName: "lesson_joins_lesson_id_center_id_fkey"; columns: ["lesson_id", "center_id"]; isOneToOne: false; referencedRelation: "lessons"; referencedColumns: ["id", "center_id"] },
          { foreignKeyName: "lesson_joins_student_id_center_id_fkey"; columns: ["student_id", "center_id"]; isOneToOne: false; referencedRelation: "students"; referencedColumns: ["id", "center_id"] },
        ]
      }
      coin_adjusters: {
        Row: { membership_id: string; center_id: string; reason: string; granted_by: string; granted_at: string }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [{ foreignKeyName: "coin_adjusters_membership_id_center_id_fkey"; columns: ["membership_id", "center_id"]; isOneToOne: true; referencedRelation: "memberships"; referencedColumns: ["id", "center_id"] }]
      }
      coin_ledger: {
        Row: { id: string; center_id: string; student_id: string; amount: number; kind: "attendance" | "homework_on_time" | "homework_score" | "mock_completed" | "personal_best" | "streak" | "expiry" | "manual" | "redemption" | "refund" | "reversal"; ref_id: string | null; skill: "reading" | "listening" | "writing" | "speaking" | "vocabulary" | "grammar" | null; note: string | null; reverses: string | null; created_by: string | null; created_at: string }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: [{ foreignKeyName: "coin_ledger_student_id_center_id_fkey"; columns: ["student_id", "center_id"]; isOneToOne: false; referencedRelation: "students"; referencedColumns: ["id", "center_id"] }]
      }
      study_weeks: {
        Row: { center_id: string; student_id: string; week_start: string; status: "study" | "frozen" | "missed"; streak: number; attended: number; lessons: number; hw_done: number; hw_due: number; bonus_entry: string | null; created_at: string }
        Insert: { student_id: string; week_start: string }
        Update: { student_id?: string }
        Relationships: []
      }
      chat_threads: {
        Row: { id: string; center_id: string; kind: string; group_id: string | null; student_id: string | null; announcements_only: boolean; last_seq: number; last_message_at: string | null; created_at: string }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: []
      }
      chat_messages: {
        Row: { id: string; seq: number; center_id: string; thread_id: string; sender_id: string; sender_name: string; sender_role: Database["public"]["Enums"]["member_role"]; body: string | null; created_at: string; deleted_at: string | null; deleted_by: string | null }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: []
      }
      chat_reads: {
        Row: { thread_id: string; membership_id: string; center_id: string; last_seq: number; read_at: string }
        Insert: { thread_id?: string }
        Update: { thread_id?: string }
        Relationships: []
      }
      student_comments: {
        Row: { id: string; center_id: string; student_id: string; author_id: string; body: string; created_at: string }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: [
          { foreignKeyName: "student_comments_author_id_center_id_fkey"; columns: ["author_id", "center_id"]; isOneToOne: false; referencedRelation: "memberships"; referencedColumns: ["id", "center_id"] },
          { foreignKeyName: "student_comments_student_id_center_id_fkey"; columns: ["student_id", "center_id"]; isOneToOne: false; referencedRelation: "students"; referencedColumns: ["id", "center_id"] },
        ]
      }
      announcements: {
        Row: { id: string; center_id: string; group_id: string | null; body: string; created_by: string; recipients: number; created_at: string }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: [
          { foreignKeyName: "announcements_group_id_center_id_fkey"; columns: ["group_id", "center_id"]; isOneToOne: false; referencedRelation: "groups"; referencedColumns: ["id", "center_id"] },
          { foreignKeyName: "announcements_created_by_center_id_fkey"; columns: ["created_by", "center_id"]; isOneToOne: false; referencedRelation: "memberships"; referencedColumns: ["id", "center_id"] },
        ]
      }
      coin_shop_items: {
        Row: { id: string; center_id: string; name: string; description: string | null; price: number; stock: number | null; active: boolean; fee_percent: number | null; created_at: string }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: []
      }
      coin_redemptions: {
        Row: { id: string; center_id: string; student_id: string; item_id: string; item_name: string; price: number; status: "requested" | "approved" | "rejected" | "cancelled"; decided_by: string | null; decided_at: string | null; note: string | null; credit_id: string | null; created_at: string }
        Insert: { id?: string }
        Update: { id?: string }
        Relationships: [{ foreignKeyName: "coin_redemptions_student_id_center_id_fkey"; columns: ["student_id", "center_id"]; isOneToOne: false; referencedRelation: "students"; referencedColumns: ["id", "center_id"] }]
      }
      expenses: {
        Row: { amount: number; category: string; center_id: string; corrects: string | null; created_at: string; created_by: string; description: string; id: string; replaced_by: string | null; spent_on: string; void_reason: string | null; voided_at: string | null; voided_by: string | null }
        Insert: { amount: number; category: string; center_id: string; corrects?: string | null; created_at?: string; created_by: string; description: string; id?: string; replaced_by?: string | null; spent_on: string; void_reason?: string | null; voided_at?: string | null; voided_by?: string | null }
        Update: { amount?: number; category?: string; center_id?: string; corrects?: string | null; created_at?: string; created_by?: string; description?: string; id?: string; replaced_by?: string | null; spent_on?: string; void_reason?: string | null; voided_at?: string | null; voided_by?: string | null }
        Relationships: []
      }
      telegram_links: {
        Row: { blocked_at: string | null; center_id: string; chat_id: number; id: string; last_seen_at: string | null; linked_at: string; membership_id: string; revoked_at: string | null; revoked_by: string | null; telegram_user_id: number; username: string | null }
        Insert: { blocked_at?: string | null; center_id: string; chat_id: number; id?: string; last_seen_at?: string | null; linked_at?: string; membership_id: string; revoked_at?: string | null; revoked_by?: string | null; telegram_user_id: number; username?: string | null }
        Update: { blocked_at?: string | null; center_id?: string; chat_id?: number; id?: string; last_seen_at?: string | null; linked_at?: string; membership_id?: string; revoked_at?: string | null; revoked_by?: string | null; telegram_user_id?: number; username?: string | null }
        Relationships: []
      }
      practice_attempts: {
        Row: { center_id: string; created_at: string; earned: number; id: string; item_id: string; score: number | null; skill: Database["public"]["Enums"]["skill"]; student_id: string; total: number }
        Insert: { center_id: string; created_at?: string; earned?: number; id?: string; item_id: string; score?: number | null; skill: Database["public"]["Enums"]["skill"]; student_id: string; total?: number }
        Update: { center_id?: string; created_at?: string; earned?: number; id?: string; item_id?: string; score?: number | null; skill?: Database["public"]["Enums"]["skill"]; student_id?: string; total?: number }
        Relationships: []
      }
      activities: {
        Row: {
          actor_id: string | null
          center_id: string
          detail: string | null
          id: string
          occurred_at: string
          ref_id: string | null
          student_id: string
          title: string
          type: Database["public"]["Enums"]["activity_type"]
        }
        Insert: {
          actor_id?: string | null
          center_id: string
          detail?: string | null
          id?: string
          occurred_at?: string
          ref_id?: string | null
          student_id: string
          title: string
          type: Database["public"]["Enums"]["activity_type"]
        }
        Update: {
          actor_id?: string | null
          center_id?: string
          detail?: string | null
          id?: string
          occurred_at?: string
          ref_id?: string | null
          student_id?: string
          title?: string
          type?: Database["public"]["Enums"]["activity_type"]
        }
        Relationships: [
          {
            foreignKeyName: "activities_actor_id_center_id_fkey"
            columns: ["actor_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "activities_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "activities_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      assignments: {
        Row: {
          revision: number
          mixed: boolean
          approved_at: string | null
          approved_by: string | null
          center_id: string
          content: Json
          course: string
          created_at: string
          created_by: string
          id: string
          level: Database["public"]["Enums"]["cefr_level"] | null
          library_item_id: string | null
          library_test_id: string | null
          library_test_section: string | null
          library_set_id: string | null
          skill: Database["public"]["Enums"]["skill"]
          source: Database["public"]["Enums"]["assignment_source"]
          status: Database["public"]["Enums"]["assignment_status"]
          sub_skill: string | null
          title: string
          updated_at: string
        }
        Insert: {
          revision?: number
          mixed?: boolean
          approved_at?: string | null
          approved_by?: string | null
          center_id: string
          content?: Json
          created_at?: string
          created_by: string
          id?: string
          level?: Database["public"]["Enums"]["cefr_level"] | null
          library_item_id?: string | null
          skill: Database["public"]["Enums"]["skill"]
          source: Database["public"]["Enums"]["assignment_source"]
          status?: Database["public"]["Enums"]["assignment_status"]
          sub_skill?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          revision?: number
          mixed?: boolean
          approved_at?: string | null
          approved_by?: string | null
          center_id?: string
          content?: Json
          created_at?: string
          created_by?: string
          id?: string
          level?: Database["public"]["Enums"]["cefr_level"] | null
          library_item_id?: string | null
          skill?: Database["public"]["Enums"]["skill"]
          source?: Database["public"]["Enums"]["assignment_source"]
          status?: Database["public"]["Enums"]["assignment_status"]
          sub_skill?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "assignments_approved_by_center_id_fkey"
            columns: ["approved_by", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "assignments_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_created_by_center_id_fkey"
            columns: ["created_by", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      audio_jobs: {
        Row: {
          id: string
          center_id: string | null
          created_by: string
          purpose: string
          provider: string
          target_bucket: string
          target_path: string
          idempotency_key: string
          draft_key: string
          script_hash: string
          answers_expected: number
          attached_at: string | null
          dismissed_at: string | null
          status: string
          progress: number
          segments_done: number
          segments_total: number | null
          attempts: number
          max_attempts: number
          lease_until: string | null
          seconds: number | null
          qa: Json | null
          error: string | null
          reviewed_by: string | null
          reviewed_at: string | null
          created_at: string
          started_at: string | null
          finished_at: string | null
          updated_at: string
        }
        Insert: {
          id?: string
          center_id?: string | null
          created_by?: string
          purpose?: string
          provider?: string
          target_bucket?: string
          target_path?: string
          idempotency_key?: string
          status?: string
          progress?: number
          segments_done?: number
          segments_total?: number | null
          attempts?: number
          max_attempts?: number
          lease_until?: string | null
          seconds?: number | null
          qa?: Json | null
          error?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          created_at?: string
          started_at?: string | null
          finished_at?: string | null
          updated_at?: string
        }
        Update: {
          id?: string
          center_id?: string | null
          created_by?: string
          purpose?: string
          provider?: string
          target_bucket?: string
          target_path?: string
          idempotency_key?: string
          status?: string
          progress?: number
          segments_done?: number
          segments_total?: number | null
          attempts?: number
          max_attempts?: number
          lease_until?: string | null
          seconds?: number | null
          qa?: Json | null
          error?: string | null
          reviewed_by?: string | null
          reviewed_at?: string | null
          created_at?: string
          started_at?: string | null
          finished_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      ai_requests: {
        Row: {
          provider_ref: string | null
          reserved_usd: number
          reasoning_tokens: number | null
          audio_tokens: number | null
          cost_status: string | null
          job_id: string | null
          finished_at: string | null
          center_id: string
          completion_tokens: number | null
          cost_usd: number | null
          created_at: string
          id: number
          kind: string
          model: string | null
          ok: boolean | null
          prompt_tokens: number | null
          user_id: string | null
        }
        Insert: {
          provider_ref?: string | null
          reserved_usd?: number
          reasoning_tokens?: number | null
          audio_tokens?: number | null
          cost_status?: string | null
          job_id?: string | null
          finished_at?: string | null
          center_id: string
          completion_tokens?: number | null
          cost_usd?: number | null
          created_at?: string
          id?: number
          kind: string
          model?: string | null
          ok?: boolean | null
          prompt_tokens?: number | null
          user_id: string | null
        }
        Update: {
          provider_ref?: string | null
          reserved_usd?: number
          reasoning_tokens?: number | null
          audio_tokens?: number | null
          cost_status?: string | null
          job_id?: string | null
          finished_at?: string | null
          center_id?: string
          completion_tokens?: number | null
          cost_usd?: number | null
          created_at?: string
          id?: number
          kind?: string
          model?: string | null
          ok?: boolean | null
          prompt_tokens?: number | null
          user_id?: string
        }
        Relationships: []
      }
      assignment_keys: {
        Row: {
          answers: Json
          assignment_id: string
          center_id: string
          staff_notes: Json
          transcript: string | null
        }
        Insert: {
          answers?: Json
          assignment_id: string
          center_id: string
          transcript?: string | null
        }
        Update: {
          answers?: Json
          assignment_id?: string
          center_id?: string
          transcript?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignment_keys_assignment_id_center_id_fkey"
            columns: ["assignment_id", "center_id"]
            isOneToOne: true
            referencedRelation: "assignments"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      attendance_records: {
        Row: {
          center_id: string
          id: string
          lesson_id: string
          marked_at: string
          marked_by: string | null
          note: string | null
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: string
        }
        Insert: {
          center_id: string
          id?: string
          lesson_id: string
          marked_at?: string
          marked_by?: string | null
          note?: string | null
          status: Database["public"]["Enums"]["attendance_status"]
          student_id: string
        }
        Update: {
          center_id?: string
          id?: string
          lesson_id?: string
          marked_at?: string
          marked_by?: string | null
          note?: string | null
          status?: Database["public"]["Enums"]["attendance_status"]
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_records_lesson_id_center_id_fkey"
            columns: ["lesson_id", "center_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "attendance_records_marked_by_center_id_fkey"
            columns: ["marked_by", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "attendance_records_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "attendance_records_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_user_id: string | null
          at: string
          center_id: string | null
          id: number
          new_data: Json | null
          old_data: Json | null
          row_id: string | null
          table_name: string
        }
        Insert: {
          action: string
          actor_user_id?: string | null
          at?: string
          center_id?: string | null
          id?: never
          new_data?: Json | null
          old_data?: Json | null
          row_id?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          at?: string
          center_id?: string | null
          id?: never
          new_data?: Json | null
          old_data?: Json | null
          row_id?: string | null
          table_name?: string
        }
        Relationships: []
      }
      branches: {
        Row: {
          address: string | null
          center_id: string
          created_at: string
          id: string
          name: string
          phone: string | null
          status: Database["public"]["Enums"]["record_status"]
        }
        Insert: {
          address?: string | null
          center_id: string
          created_at?: string
          id?: string
          name: string
          phone?: string | null
          status?: Database["public"]["Enums"]["record_status"]
        }
        Update: {
          address?: string | null
          center_id?: string
          created_at?: string
          id?: string
          name?: string
          phone?: string | null
          status?: Database["public"]["Enums"]["record_status"]
        }
        Relationships: [
          {
            foreignKeyName: "branches_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
        ]
      }
      centers: {
        Row: {
          assessment_enabled: boolean
          assessment_policy: Database["public"]["Enums"]["assessment_policy"]
          auto_billing: boolean
          package_counting: "held" | "held_except_excused" | "attended"
          package_notice: number
          coins_enabled: boolean
          weekly_report: boolean
          coin_rules: Json
          payroll_enabled: boolean
          created_at: string
          currency: string
          id: string
          name: string
          receipt_seq: number
          slug: string
          timezone: string
          phone: string | null
          address: string | null
          is_demo: boolean
          onboarding_dismissed_at: string | null
        }
        Insert: {
          assessment_enabled?: boolean
          assessment_policy?: Database["public"]["Enums"]["assessment_policy"]
          auto_billing?: boolean
          package_counting?: "held" | "held_except_excused" | "attended"
          package_notice?: number
          coins_enabled?: boolean
          weekly_report?: boolean
          coin_rules?: Json
          payroll_enabled?: boolean
          created_at?: string
          currency?: string
          id?: string
          name: string
          receipt_seq?: number
          slug: string
          timezone?: string
          phone?: string | null
          address?: string | null
          is_demo?: boolean
          onboarding_dismissed_at?: string | null
        }
        Update: {
          assessment_enabled?: boolean
          assessment_policy?: Database["public"]["Enums"]["assessment_policy"]
          auto_billing?: boolean
          package_counting?: "held" | "held_except_excused" | "attended"
          package_notice?: number
          coins_enabled?: boolean
          weekly_report?: boolean
          coin_rules?: Json
          payroll_enabled?: boolean
          created_at?: string
          currency?: string
          id?: string
          name?: string
          receipt_seq?: number
          slug?: string
          timezone?: string
          phone?: string | null
          address?: string | null
          is_demo?: boolean
          onboarding_dismissed_at?: string | null
        }
        Relationships: []
      }
      courses: {
        Row: {
          center_id: string
          code: string
          created_at: string
          default_monthly_fee: number
          description: string | null
          duration_weeks: number | null
          id: string
          level: Database["public"]["Enums"]["cefr_level"] | null
          name: string
          status: Database["public"]["Enums"]["record_status"]
        }
        Insert: {
          center_id: string
          code: string
          created_at?: string
          default_monthly_fee?: number
          description?: string | null
          duration_weeks?: number | null
          id?: string
          level?: Database["public"]["Enums"]["cefr_level"] | null
          name: string
          status?: Database["public"]["Enums"]["record_status"]
        }
        Update: {
          center_id?: string
          code?: string
          created_at?: string
          default_monthly_fee?: number
          description?: string | null
          duration_weeks?: number | null
          id?: string
          level?: Database["public"]["Enums"]["cefr_level"] | null
          name?: string
          status?: Database["public"]["Enums"]["record_status"]
        }
        Relationships: [
          {
            foreignKeyName: "courses_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          left_reason: string | null
          left_note: string | null
          ended_by: string | null
          ended_at: string | null
          center_id: string
          created_at: string
          discount_percent: number
          billing_mode: "monthly" | "package" | "course"
          plan_price: number | null
          package_lessons: number | null
          instalments: number | null
          plan_started_on: string | null
          plan_set_at: string | null
          due_day: number
          end_date: string | null
          group_id: string
          id: string
          monthly_fee: number
          start_date: string
          status: Database["public"]["Enums"]["enrollment_status"]
          student_id: string
        }
        Insert: {
          left_reason?: string | null
          left_note?: string | null
          ended_by?: string | null
          ended_at?: string | null
          center_id: string
          created_at?: string
          discount_percent?: number
          billing_mode?: "monthly" | "package" | "course"
          plan_price?: number | null
          package_lessons?: number | null
          instalments?: number | null
          plan_started_on?: string | null
          plan_set_at?: string | null
          due_day?: number
          end_date?: string | null
          group_id: string
          id?: string
          monthly_fee: number
          start_date?: string
          status?: Database["public"]["Enums"]["enrollment_status"]
          student_id: string
        }
        Update: {
          left_reason?: string | null
          left_note?: string | null
          ended_by?: string | null
          ended_at?: string | null
          center_id?: string
          created_at?: string
          discount_percent?: number
          billing_mode?: "monthly" | "package" | "course"
          plan_price?: number | null
          package_lessons?: number | null
          instalments?: number | null
          plan_started_on?: string | null
          plan_set_at?: string | null
          due_day?: number
          end_date?: string | null
          group_id?: string
          id?: string
          monthly_fee?: number
          start_date?: string
          status?: Database["public"]["Enums"]["enrollment_status"]
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "group_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "enrollments_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "enrollments_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "enrollments_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      group_schedule_slots: {
        Row: {
          center_id: string
          end_time: string
          group_id: string
          id: string
          room_id: string | null
          start_time: string
          weekday: number
        }
        Insert: {
          center_id: string
          end_time: string
          group_id: string
          id?: string
          room_id?: string | null
          start_time: string
          weekday: number
        }
        Update: {
          center_id?: string
          end_time?: string
          group_id?: string
          id?: string
          room_id?: string | null
          start_time?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "group_schedule_slots_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "group_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "group_schedule_slots_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "group_schedule_slots_room_id_center_id_fkey"
            columns: ["room_id", "center_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      groups: {
        Row: {
          branch_id: string
          capacity: number | null
          center_id: string
          course_id: string
          created_at: string
          end_date: string | null
          id: string
          mentor_id: string | null
          name: string
          room_id: string | null
          short_name: string | null
          start_date: string | null
          status: Database["public"]["Enums"]["record_status"]
          updated_at: string
        }
        Insert: {
          branch_id: string
          capacity?: number | null
          center_id: string
          course_id: string
          created_at?: string
          end_date?: string | null
          id?: string
          mentor_id?: string | null
          name: string
          room_id?: string | null
          short_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
        }
        Update: {
          branch_id?: string
          capacity?: number | null
          center_id?: string
          course_id?: string
          created_at?: string
          end_date?: string | null
          id?: string
          mentor_id?: string | null
          name?: string
          room_id?: string | null
          short_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "groups_branch_id_center_id_fkey"
            columns: ["branch_id", "center_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "groups_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_course_id_center_id_fkey"
            columns: ["course_id", "center_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "groups_mentor_id_center_id_fkey"
            columns: ["mentor_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "groups_room_id_center_id_fkey"
            columns: ["room_id", "center_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      guardians: {
        Row: {
          center_id: string
          created_at: string
          full_name: string
          id: string
          is_primary: boolean
          membership_id: string | null
          phone: string | null
          relationship: string | null
          student_id: string
        }
        Insert: {
          center_id: string
          created_at?: string
          full_name: string
          id?: string
          is_primary?: boolean
          membership_id?: string | null
          phone?: string | null
          relationship?: string | null
          student_id: string
        }
        Update: {
          center_id?: string
          created_at?: string
          full_name?: string
          id?: string
          is_primary?: boolean
          membership_id?: string | null
          phone?: string | null
          relationship?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guardians_membership_id_center_id_fkey"
            columns: ["membership_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "guardians_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "guardians_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      homework: {
        Row: {
          audience: string
          answers_released_at: string | null
          answers_released_by: string | null
          models_released_at: string | null
          models_released_by: string | null
          withdrawn_at: string | null
          withdrawn_by: string | null
          withdrawn_reason: string | null
          exam: string | null
          exam_title: string | null
          exam_parts: string[] | null
          assigned_at: string
          assigned_by: string
          assignment_id: string
          center_id: string
          due_at: string
          group_id: string
          id: string
          note: string | null
        }
        Insert: {
          audience?: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
          withdrawn_reason?: string | null
          exam?: string | null
          exam_title?: string | null
          assigned_at?: string
          assigned_by: string
          assignment_id: string
          center_id: string
          due_at: string
          group_id: string
          id?: string
          note?: string | null
        }
        Update: {
          audience?: string
          withdrawn_at?: string | null
          withdrawn_by?: string | null
          withdrawn_reason?: string | null
          exam?: string | null
          exam_title?: string | null
          assigned_at?: string
          assigned_by?: string
          assignment_id?: string
          center_id?: string
          due_at?: string
          group_id?: string
          id?: string
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "homework_assigned_by_center_id_fkey"
            columns: ["assigned_by", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "homework_assignment_id_center_id_fkey"
            columns: ["assignment_id", "center_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "homework_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "group_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "homework_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      invoice_credits: {
        Row: {
          actor_id: string | null
          amount: number
          at: string
          center_id: string
          id: string
          invoice_id: string
          note: string | null
          reason: Database["public"]["Enums"]["credit_reason"]
          reverses: string | null
          student_id: string
        }
        Insert: {
          actor_id?: string | null
          amount: number
          at?: string
          center_id: string
          id?: string
          invoice_id: string
          note?: string | null
          reason: Database["public"]["Enums"]["credit_reason"]
          reverses?: string | null
          student_id: string
        }
        Update: {
          actor_id?: string | null
          amount?: number
          at?: string
          center_id?: string
          id?: string
          invoice_id?: string
          note?: string | null
          reason?: Database["public"]["Enums"]["credit_reason"]
          reverses?: string | null
          student_id?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          amount: number
          center_id: string
          created_at: string
          due_date: string
          enrollment_id: string
          kind: "monthly" | "package" | "course"
          seq: number | null
          of_n: number | null
          lessons: number | null
          id: string
          last_reminded_at: string | null
          period: string
          status: Database["public"]["Enums"]["invoice_status"]
          student_id: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        Insert: {
          amount: number
          center_id: string
          created_at?: string
          due_date: string
          enrollment_id: string
          kind?: "monthly" | "package" | "course"
          seq?: number | null
          of_n?: number | null
          lessons?: number | null
          id?: string
          last_reminded_at?: string | null
          period: string
          status?: Database["public"]["Enums"]["invoice_status"]
          student_id: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          amount?: number
          center_id?: string
          created_at?: string
          due_date?: string
          enrollment_id?: string
          kind?: "monthly" | "package" | "course"
          seq?: number | null
          of_n?: number | null
          lessons?: number | null
          id?: string
          last_reminded_at?: string | null
          period?: string
          status?: Database["public"]["Enums"]["invoice_status"]
          student_id?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_enrollment_id_center_id_fkey"
            columns: ["enrollment_id", "center_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "invoices_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "invoices_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      lessons: {
        Row: {
          center_id: string
          created_at: string
          ends_at: string
          group_id: string
          id: string
          mentor_id: string | null
          room_id: string | null
          starts_at: string
          status: Database["public"]["Enums"]["lesson_status"]
          topic: string | null
        }
        Insert: {
          center_id: string
          created_at?: string
          ends_at: string
          group_id: string
          id?: string
          mentor_id?: string | null
          room_id?: string | null
          starts_at: string
          status?: Database["public"]["Enums"]["lesson_status"]
          topic?: string | null
        }
        Update: {
          center_id?: string
          created_at?: string
          ends_at?: string
          group_id?: string
          id?: string
          mentor_id?: string | null
          room_id?: string | null
          starts_at?: string
          status?: Database["public"]["Enums"]["lesson_status"]
          topic?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lessons_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "group_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "lessons_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "lessons_mentor_id_center_id_fkey"
            columns: ["mentor_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "lessons_room_id_center_id_fkey"
            columns: ["room_id", "center_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      lead_events: {
        Row: {
          id: string
          center_id: string
          lead_id: string
          kind: string
          stage: Database["public"]["Enums"]["lead_stage"] | null
          lost_reason: Database["public"]["Enums"]["lead_lost_reason"] | null
          note: string | null
          actor_id: string | null
          at: string
        }
        Insert: {
          id?: string
          center_id: string
          lead_id: string
          kind: string
          stage?: Database["public"]["Enums"]["lead_stage"] | null
          lost_reason?: Database["public"]["Enums"]["lead_lost_reason"] | null
          note?: string | null
          actor_id?: string | null
          at?: string
        }
        Update: {
          id?: string
          center_id?: string
          lead_id?: string
          kind?: string
          stage?: Database["public"]["Enums"]["lead_stage"] | null
          lost_reason?: Database["public"]["Enums"]["lead_lost_reason"] | null
          note?: string | null
          actor_id?: string | null
          at?: string
        }
        Relationships: []
      }
      lead_forms: {
        Row: { center_id: string; enabled: boolean; with_test: boolean; updated_at: string; updated_by: string | null }
        Insert: { center_id: string; enabled?: boolean; with_test?: boolean; updated_at?: string; updated_by?: string | null }
        Update: { center_id?: string; enabled?: boolean; with_test?: boolean; updated_at?: string; updated_by?: string | null }
        Relationships: []
      }
      leads: {
        Row: {
          id: string
          center_id: string
          branch_id: string | null
          full_name: string
          phone: string | null
          phone_digits: string | null
          contact_name: string | null
          source: Database["public"]["Enums"]["lead_source"]
          source_note: string | null
          stage: Database["public"]["Enums"]["lead_stage"]
          lost_reason: Database["public"]["Enums"]["lead_lost_reason"] | null
          lost_note: string | null
          course_id: string | null
          level: string | null
          next_follow_up_on: string | null
          assigned_to: string | null
          trial_lesson_id: string | null
          student_id: string | null
          test_correct: number | null
          test_total: number | null
          test_level: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          center_id: string
          branch_id?: string | null
          full_name: string
          phone?: string | null
          contact_name?: string | null
          source?: Database["public"]["Enums"]["lead_source"]
          source_note?: string | null
          stage?: Database["public"]["Enums"]["lead_stage"]
          lost_reason?: Database["public"]["Enums"]["lead_lost_reason"] | null
          lost_note?: string | null
          course_id?: string | null
          level?: string | null
          next_follow_up_on?: string | null
          assigned_to?: string | null
          trial_lesson_id?: string | null
          student_id?: string | null
          test_correct?: number | null
          test_total?: number | null
          test_level?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          center_id?: string
          branch_id?: string | null
          full_name?: string
          phone?: string | null
          contact_name?: string | null
          source?: Database["public"]["Enums"]["lead_source"]
          source_note?: string | null
          stage?: Database["public"]["Enums"]["lead_stage"]
          lost_reason?: Database["public"]["Enums"]["lead_lost_reason"] | null
          lost_note?: string | null
          course_id?: string | null
          level?: string | null
          next_follow_up_on?: string | null
          assigned_to?: string | null
          trial_lesson_id?: string | null
          student_id?: string | null
          test_correct?: number | null
          test_total?: number | null
          test_level?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      library_answer_keys: {
        Row: {
          answers: Json
          item_id: string
        }
        Insert: {
          answers?: Json
          item_id: string
        }
        Update: {
          answers?: Json
          item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_answer_keys_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: true
            referencedRelation: "library_items"
            referencedColumns: ["id"]
          },
        ]
      }
      library_test_keys: {
        Row: { answers: Json; test_id: string; transcripts: Json }
        Insert: { answers?: Json; test_id: string; transcripts?: Json }
        Update: { answers?: Json; test_id?: string; transcripts?: Json }
        Relationships: [
          {
            foreignKeyName: "library_test_keys_test_id_fkey"
            columns: ["test_id"]
            isOneToOne: true
            referencedRelation: "library_tests"
            referencedColumns: ["id"]
          },
        ]
      }
      library_tests: {
        Row: {
          course: string
          created_at: string
          created_by: string | null
          id: string
          level: Database["public"]["Enums"]["cefr_level"] | null
          published_at: string | null
          question_count: number
          sections: Json
          skill: Database["public"]["Enums"]["skill"]
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          level?: Database["public"]["Enums"]["cefr_level"] | null
          published_at?: string | null
          question_count?: number
          sections?: Json
          skill: Database["public"]["Enums"]["skill"]
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          level?: Database["public"]["Enums"]["cefr_level"] | null
          published_at?: string | null
          question_count?: number
          sections?: Json
          skill?: Database["public"]["Enums"]["skill"]
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      library_items: {
        Row: {
          attribution: string | null
          audio_path: string | null
          audio_url: string | null
          created_by: string | null
          updated_at: string | null
          author: string | null
          body_format: string
          body_html: string | null
          created_at: string
          description: string | null
          discussion: Json
          duration_seconds: number | null
          id: string
          kind: string
          level_max: Database["public"]["Enums"]["cefr_level"] | null
          level_min: Database["public"]["Enums"]["cefr_level"] | null
          licence: string | null
          minutes: number | null
          questions: Json
          skill: Database["public"]["Enums"]["skill"]
          source_name: string | null
          source_url: string | null
          status: string
          summary: string | null
          title: string
          topics: string[]
          transcript: Json | null
          vocabulary: Json
        }
        Insert: {
          attribution?: string | null
          audio_path?: string | null
          audio_url?: string | null
          created_by?: string | null
          updated_at?: string | null
          author?: string | null
          body_format?: string
          body_html?: string | null
          created_at?: string
          description?: string | null
          discussion?: Json
          duration_seconds?: number | null
          id: string
          kind: string
          level_max?: Database["public"]["Enums"]["cefr_level"] | null
          level_min?: Database["public"]["Enums"]["cefr_level"] | null
          licence?: string | null
          minutes?: number | null
          questions?: Json
          skill: Database["public"]["Enums"]["skill"]
          source_name?: string | null
          source_url?: string | null
          status?: string
          summary?: string | null
          title: string
          topics?: string[]
          transcript?: Json | null
          vocabulary?: Json
        }
        Update: {
          attribution?: string | null
          audio_path?: string | null
          audio_url?: string | null
          created_by?: string | null
          updated_at?: string | null
          author?: string | null
          body_format?: string
          body_html?: string | null
          created_at?: string
          description?: string | null
          discussion?: Json
          duration_seconds?: number | null
          id?: string
          kind?: string
          level_max?: Database["public"]["Enums"]["cefr_level"] | null
          level_min?: Database["public"]["Enums"]["cefr_level"] | null
          licence?: string | null
          minutes?: number | null
          questions?: Json
          skill?: Database["public"]["Enums"]["skill"]
          source_name?: string | null
          source_url?: string | null
          status?: string
          summary?: string | null
          title?: string
          topics?: string[]
          transcript?: Json | null
          vocabulary?: Json
        }
        Relationships: []
      }
      memberships: {
        Row: {
          branch_id: string | null
          center_id: string
          created_at: string
          email: string | null
          full_name: string
          id: string
          invite_code: string | null
          invite_expires_at: string | null
          invited_by: string | null
          phone: string | null
          role: Database["public"]["Enums"]["member_role"]
          status: Database["public"]["Enums"]["member_status"]
          user_id: string | null
        }
        Insert: {
          branch_id?: string | null
          center_id: string
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          invite_code?: string | null
          invite_expires_at?: string | null
          invited_by?: string | null
          phone?: string | null
          role: Database["public"]["Enums"]["member_role"]
          status?: Database["public"]["Enums"]["member_status"]
          user_id?: string | null
        }
        Update: {
          branch_id?: string | null
          center_id?: string
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          invite_code?: string | null
          invite_expires_at?: string | null
          invited_by?: string | null
          phone?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          status?: Database["public"]["Enums"]["member_status"]
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "memberships_branch_id_center_id_fkey"
            columns: ["branch_id", "center_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "memberships_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "memberships_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id"]
          },
        ]
      }
      mock_attempts: {
        Row: {
          answers: Json
          band: number | null
          center_id: string
          deadline_at: string
          disqualified_at: string | null
          disqualify_reason: string | null
          focus_lost: number
          id: string
          marks: Json | null
          mock_session_id: string
          raw_score: number | null
          skill: Database["public"]["Enums"]["skill"]
          started_at: string
          student_id: string
          submitted_at: string | null
          test_id: string
          total: number | null
        }
        Insert: { center_id: string; deadline_at: string; mock_session_id: string; skill: Database["public"]["Enums"]["skill"]; student_id: string; test_id: string }
        Update: { answers?: Json }
        Relationships: [
          {
            foreignKeyName: "mock_attempts_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      mock_incidents: {
        Row: {
          center_id: string
          created_at: string
          id: string
          kind: string
          mock_session_id: string
          note: string
          recorded_by: string
          student_id: string | null
        }
        Insert: { [_ in never]: never }
        Update: { [_ in never]: never }
        Relationships: [
          {
            foreignKeyName: "mock_incidents_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_incidents_recorded_by_center_id_fkey"
            columns: ["recorded_by", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      mock_results: {
        Row: {
          listening_raw: number | null
          reading_raw: number | null
          reading_total: number | null
          listening_total: number | null
          reading_course: string | null
          released_at: string | null
          center_id: string
          id: string
          listening_band: number | null
          mock_session_id: string
          notes: string | null
          reading_band: number | null
          speaking_band: number | null
          reading_score: number | null
          listening_score: number | null
          writing_score: number | null
          speaking_score: number | null
          status: Database["public"]["Enums"]["mock_result_status"]
          student_id: string
          updated_at: string
          weaknesses: string[]
          writing_band: number | null
        }
        Insert: {
          listening_raw?: number | null
          reading_raw?: number | null
          reading_total?: number | null
          listening_total?: number | null
          reading_course?: string | null
          released_at?: string | null
          center_id: string
          id?: string
          listening_band?: number | null
          mock_session_id: string
          notes?: string | null
          reading_band?: number | null
          speaking_band?: number | null
          reading_score?: number | null
          listening_score?: number | null
          writing_score?: number | null
          speaking_score?: number | null
          status?: Database["public"]["Enums"]["mock_result_status"]
          student_id: string
          updated_at?: string
          weaknesses?: string[]
          writing_band?: number | null
        }
        Update: {
          listening_raw?: number | null
          reading_raw?: number | null
          reading_total?: number | null
          listening_total?: number | null
          reading_course?: string | null
          released_at?: string | null
          center_id?: string
          id?: string
          listening_band?: number | null
          mock_session_id?: string
          notes?: string | null
          reading_band?: number | null
          speaking_band?: number | null
          reading_score?: number | null
          listening_score?: number | null
          writing_score?: number | null
          speaking_score?: number | null
          status?: Database["public"]["Enums"]["mock_result_status"]
          student_id?: string
          updated_at?: string
          weaknesses?: string[]
          writing_band?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mock_results_mock_session_id_center_id_fkey"
            columns: ["mock_session_id", "center_id"]
            isOneToOne: false
            referencedRelation: "mock_sessions"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_results_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_results_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      mock_sessions: {
        Row: {
          listening_test_id: string | null
          reading_test_id: string | null
          center_id: string
          created_at: string
          examiner_id: string | null
          exam: string
          group_id: string | null
          id: string
          modules: Database["public"]["Enums"]["skill"][]
          name: string
          room_id: string | null
          scheduled_at: string
          status: Database["public"]["Enums"]["mock_status"]
          version: string | null
        }
        Insert: {
          listening_test_id?: string | null
          reading_test_id?: string | null
          center_id: string
          created_at?: string
          examiner_id?: string | null
          exam?: string
          group_id?: string | null
          id?: string
          modules?: Database["public"]["Enums"]["skill"][]
          name: string
          room_id?: string | null
          scheduled_at: string
          status?: Database["public"]["Enums"]["mock_status"]
          version?: string | null
        }
        Update: {
          listening_test_id?: string | null
          reading_test_id?: string | null
          center_id?: string
          created_at?: string
          examiner_id?: string | null
          exam?: string
          group_id?: string | null
          id?: string
          modules?: Database["public"]["Enums"]["skill"][]
          name?: string
          room_id?: string | null
          scheduled_at?: string
          status?: Database["public"]["Enums"]["mock_status"]
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "mock_sessions_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mock_sessions_examiner_id_center_id_fkey"
            columns: ["examiner_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_sessions_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "group_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_sessions_group_id_center_id_fkey"
            columns: ["group_id", "center_id"]
            isOneToOne: false
            referencedRelation: "groups"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_sessions_room_id_center_id_fkey"
            columns: ["room_id", "center_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          center_id: string
          channel: Database["public"]["Enums"]["notification_channel"]
          created_at: string
          data: Json
          id: string
          read_at: string | null
          recipient_id: string
          sent_at: string | null
          status: Database["public"]["Enums"]["notification_status"]
          title: string
        }
        Insert: {
          body?: string | null
          center_id: string
          channel?: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          data?: Json
          id?: string
          read_at?: string | null
          recipient_id: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["notification_status"]
          title: string
        }
        Update: {
          body?: string | null
          center_id?: string
          channel?: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          data?: Json
          id?: string
          read_at?: string | null
          recipient_id?: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["notification_status"]
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_recipient_id_center_id_fkey"
            columns: ["recipient_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          center_id: string
          created_at: string
          id: string
          invoice_id: string | null
          kind: Database["public"]["Enums"]["payment_kind"]
          method: Database["public"]["Enums"]["payment_method"]
          note: string | null
          paid_at: string
          provider_txn_id: string | null
          receipt_no: string
          received_by: string | null
          refund_of: string | null
          student_id: string
        }
        Insert: {
          amount: number
          center_id: string
          created_at?: string
          id?: string
          invoice_id?: string | null
          kind?: Database["public"]["Enums"]["payment_kind"]
          method: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_at?: string
          provider_txn_id?: string | null
          receipt_no: string
          received_by?: string | null
          refund_of?: string | null
          student_id: string
        }
        Update: {
          amount?: number
          center_id?: string
          created_at?: string
          id?: string
          invoice_id?: string | null
          kind?: Database["public"]["Enums"]["payment_kind"]
          method?: Database["public"]["Enums"]["payment_method"]
          note?: string | null
          paid_at?: string
          provider_txn_id?: string | null
          receipt_no?: string
          received_by?: string | null
          refund_of?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_invoice_id_center_id_fkey"
            columns: ["invoice_id", "center_id"]
            isOneToOne: false
            referencedRelation: "invoice_balances"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "payments_invoice_id_center_id_fkey"
            columns: ["invoice_id", "center_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "payments_received_by_center_id_fkey"
            columns: ["received_by", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "payments_refund_of_fkey"
            columns: ["refund_of"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "payments_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          locale: string | null
          phone: string | null
        }
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          locale?: string | null
          phone?: string | null
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          locale?: string | null
          phone?: string | null
        }
        Relationships: []
      }
      rooms: {
        Row: {
          branch_id: string
          capacity: number | null
          center_id: string
          id: string
          name: string
        }
        Insert: {
          branch_id: string
          capacity?: number | null
          center_id: string
          id?: string
          name: string
        }
        Update: {
          branch_id?: string
          capacity?: number | null
          center_id?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "rooms_branch_id_center_id_fkey"
            columns: ["branch_id", "center_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "rooms_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
        ]
      }
      student_logins: {
        Row: {
          center_id: string
          changed_at: string | null
          created_at: string
          delivered_at: string | null
          id: string
          issued_at: string
          issued_by: string | null
          login: string
          membership_id: string | null
          must_change: boolean
          request_at: string | null
          request_key: string | null
          student_id: string
          temp_expires_at: string | null
          user_id: string | null
        }
        Insert: never
        Update: never
        Relationships: []
      }
      students: {
        Row: {
          branch_id: string | null
          center_id: string
          created_at: string
          date_of_birth: string | null
          email: string | null
          full_name: string
          id: string
          joined_on: string
          membership_id: string | null
          notes: string | null
          phone: string | null
          status: Database["public"]["Enums"]["student_status"]
          updated_at: string
        }
        Insert: {
          branch_id?: string | null
          center_id: string
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          full_name: string
          id?: string
          joined_on?: string
          membership_id?: string | null
          notes?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["student_status"]
          updated_at?: string
        }
        Update: {
          branch_id?: string | null
          center_id?: string
          created_at?: string
          date_of_birth?: string | null
          email?: string | null
          full_name?: string
          id?: string
          joined_on?: string
          membership_id?: string | null
          notes?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["student_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_branch_id_center_id_fkey"
            columns: ["branch_id", "center_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "students_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "students_membership_id_center_id_fkey"
            columns: ["membership_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      submissions: {
        Row: {
          attempt: number
          returned_at: string | null
          return_note: string | null
          first_submitted_at: string | null
          deadline_at: string | null
          reviewed_via: Database["public"]["Enums"]["assessment_release_kind"] | null
          answers: Json
          center_id: string
          feedback: string | null
          homework_id: string
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          score: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["submission_status"]
          student_id: string
          submitted_at: string | null
          updated_at: string
        }
        Insert: {
          attempt?: number
          returned_at?: string | null
          return_note?: string | null
          first_submitted_at?: string | null
          deadline_at?: string | null
          reviewed_via?: Database["public"]["Enums"]["assessment_release_kind"] | null
          answers?: Json
          center_id: string
          feedback?: string | null
          homework_id: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          score?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["submission_status"]
          student_id: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          attempt?: number
          returned_at?: string | null
          return_note?: string | null
          first_submitted_at?: string | null
          deadline_at?: string | null
          reviewed_via?: Database["public"]["Enums"]["assessment_release_kind"] | null
          answers?: Json
          center_id?: string
          feedback?: string | null
          homework_id?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          score?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["submission_status"]
          student_id?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "submissions_homework_id_center_id_fkey"
            columns: ["homework_id", "center_id"]
            isOneToOne: false
            referencedRelation: "homework"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "submissions_reviewed_by_center_id_fkey"
            columns: ["reviewed_by", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "submissions_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "submissions_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
    }
    Views: {
      coin_balances: {
        Row: { center_id: string | null; student_id: string | null; balance: number | null; earned: number | null }
        Relationships: []
      }
      group_attendance: {
        Row: {
          came: number | null
          center_id: string | null
          group_id: string | null
          marked: number | null
        }
        Relationships: []
      }
      group_overview: {
        Row: {
          branch_id: string | null
          capacity: number | null
          center_id: string | null
          course_id: string | null
          id: string | null
          mentor_id: string | null
          name: string | null
          next_lesson_at: string | null
          room_id: string | null
          short_name: string | null
          start_date: string | null
          status: Database["public"]["Enums"]["record_status"] | null
          student_count: number | null
        }
        Insert: {
          branch_id?: string | null
          capacity?: number | null
          center_id?: string | null
          course_id?: string | null
          id?: string | null
          mentor_id?: string | null
          name?: string | null
          next_lesson_at?: never
          room_id?: string | null
          short_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["record_status"] | null
          student_count?: never
        }
        Update: {
          branch_id?: string | null
          capacity?: number | null
          center_id?: string | null
          course_id?: string | null
          id?: string | null
          mentor_id?: string | null
          name?: string | null
          next_lesson_at?: never
          room_id?: string | null
          short_name?: string | null
          start_date?: string | null
          status?: Database["public"]["Enums"]["record_status"] | null
          student_count?: never
        }
        Relationships: [
          {
            foreignKeyName: "groups_branch_id_center_id_fkey"
            columns: ["branch_id", "center_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "groups_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "groups_course_id_center_id_fkey"
            columns: ["course_id", "center_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "groups_mentor_id_center_id_fkey"
            columns: ["mentor_id", "center_id"]
            isOneToOne: false
            referencedRelation: "memberships"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "groups_room_id_center_id_fkey"
            columns: ["room_id", "center_id"]
            isOneToOne: false
            referencedRelation: "rooms"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      invoice_balances: {
        Row: {
          amount: number | null
          balance: number | null
          center_id: string | null
          credited: number | null
          kind: "monthly" | "package" | "course" | null
          seq: number | null
          of_n: number | null
          lessons: number | null
          due_date: string | null
          enrollment_id: string | null
          id: string | null
          paid: number | null
          payment_status: string | null
          period: string | null
          student_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_enrollment_id_center_id_fkey"
            columns: ["enrollment_id", "center_id"]
            isOneToOne: false
            referencedRelation: "enrollments"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "invoices_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "invoices_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      lead_conversion: {
        Row: {
          center_id: string | null
          month: string | null
          source: Database["public"]["Enums"]["lead_source"] | null
          leads: number | null
          enrolled: number | null
          ever_lost: number | null
          open: number | null
        }
        Relationships: []
      }
      lead_losses: {
        Row: {
          center_id: string | null
          month: string | null
          lost_reason: Database["public"]["Enums"]["lead_lost_reason"] | null
          lost: number | null
        }
        Relationships: []
      }
      mock_result_scores: {
        Row: {
          listening_raw: number | null
          reading_raw: number | null
          reading_total: number | null
          listening_total: number | null
          reading_course: string | null
          released_at: string | null
          center_id: string | null
          id: string | null
          listening_band: number | null
          mock_session_id: string | null
          notes: string | null
          overall_band: number | null
          reading_band: number | null
          speaking_band: number | null
          reading_score: number | null
          listening_score: number | null
          writing_score: number | null
          speaking_score: number | null
          overall_score: number | null
          cefr_level: string | null
          status: Database["public"]["Enums"]["mock_result_status"] | null
          student_id: string | null
          updated_at: string | null
          weaknesses: string[] | null
          writing_band: number | null
        }
        Insert: {
          center_id?: string | null
          id?: string | null
          listening_band?: number | null
          mock_session_id?: string | null
          notes?: string | null
          overall_band?: never
          reading_band?: number | null
          speaking_band?: number | null
          reading_score?: number | null
          listening_score?: number | null
          writing_score?: number | null
          speaking_score?: number | null
          overall_score: number | null
          cefr_level: string | null
          status?: Database["public"]["Enums"]["mock_result_status"] | null
          student_id?: string | null
          updated_at?: string | null
          weaknesses?: string[] | null
          writing_band?: number | null
        }
        Update: {
          center_id?: string | null
          id?: string | null
          listening_band?: number | null
          mock_session_id?: string | null
          notes?: string | null
          overall_band?: never
          reading_band?: number | null
          speaking_band?: number | null
          reading_score?: number | null
          listening_score?: number | null
          writing_score?: number | null
          speaking_score?: number | null
          overall_score: number | null
          cefr_level: string | null
          status?: Database["public"]["Enums"]["mock_result_status"] | null
          student_id?: string | null
          updated_at?: string | null
          weaknesses?: string[] | null
          writing_band?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "mock_results_mock_session_id_center_id_fkey"
            columns: ["mock_session_id", "center_id"]
            isOneToOne: false
            referencedRelation: "mock_sessions"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_results_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "student_overview"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "mock_results_student_id_center_id_fkey"
            columns: ["student_id", "center_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id", "center_id"]
          },
        ]
      }
      student_overview: {
        Row: {
          attendance_pct: number | null
          attended: number | null
          branch_id: string | null
          center_id: string | null
          full_name: string | null
          hw_assigned: number | null
          hw_completed: number | null
          id: string | null
          joined_on: string | null
          last_activity_at: string | null
          last_overall_band: number | null
          open_balance: number | null
          overdue_count: number | null
          phone: string | null
          status: Database["public"]["Enums"]["student_status"] | null
          total_marked: number | null
        }
        Relationships: [
          {
            foreignKeyName: "students_branch_id_center_id_fkey"
            columns: ["branch_id", "center_id"]
            isOneToOne: false
            referencedRelation: "branches"
            referencedColumns: ["id", "center_id"]
          },
          {
            foreignKeyName: "students_center_id_fkey"
            columns: ["center_id"]
            isOneToOne: false
            referencedRelation: "centers"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      finish_ai_usage: {
        Args: { p_id: number; p_model: string; p_prompt: number; p_completion: number; p_reasoning: number; p_audio: number; p_provider_cost: number | null; p_ok: boolean; p_charge_unknown?: boolean }
        Returns: undefined
      }
      ai_access: { Args: { p_center: string }; Returns: Json }
      save_ai_plan: {
        Args: { p_code: string; p_name: string; p_per_day: number; p_per_month: number; p_budget_usd: number | null; p_no_budget_cap: boolean; p_features: string[] }
        Returns: undefined
      }
      save_center_ai_plan: {
        Args: { p_center: string; p_plan: string | null; p_per_day: number | null; p_per_month: number | null; p_budget_usd: number | null; p_no_budget_cap: boolean; p_auto_release_allowed: boolean; p_features: string[] | null; p_valid_until: string | null }
        Returns: undefined
      }
      assessment_claim: {
        Args: { p_model: string; p_cost_reported?: boolean; p_limit?: number; p_lease_seconds?: number; p_versions?: string[] }
        Returns: { job: string; token: string; attempt: number; items: number }[]
      }
      assessment_renew: {
        Args: { p_job: string; p_token: string; p_lease_seconds?: number }
        Returns: boolean
      }
      assessment_input: {
        Args: { p_job: string; p_token: string }
        Returns: Json
      }
      assessment_complete: {
        Args: { p_job: string; p_token: string; p_result: Json; p_usage?: Json }
        Returns: Json
      }
      assessment_item_save: {
        Args: { p_job: string; p_token: string; p_question: string; p_item: Json | null; p_flags?: string[]; p_usage?: Json }
        Returns: Json
      }
      assessment_yield: {
        Args: { p_job: string; p_token: string; p_usage?: Json }
        Returns: Json
      }
      assessment_fail: {
        Args: { p_job: string; p_token: string; p_code: string; p_retryable: boolean; p_usage?: Json }
        Returns: Json
      }
      request_assessment: {
        Args: { p_submission: string; p_seen?: string }
        Returns: Json
      }
      retry_assessment: {
        Args: { p_submission: string }
        Returns: string
      }
      correct_assessment: {
        Args: { p_submission: string; p_assessment: string; p_items: Json; p_score?: number | null; p_feedback?: string | null; p_expected_release?: string | null; p_band?: number | null }
        Returns: string
      }
      release_assessment: {
        Args: { p_submission: string; p_assessment: string; p_score?: number | null; p_feedback?: string | null; p_expected_release?: string | null; p_band?: number | null }
        Returns: string
      }
      set_assessment_settings: {
        Args: { p_center: string; p_enabled: boolean | null; p_policy: Database["public"]["Enums"]["assessment_policy"] | null }
        Returns: undefined
      }
      assessment_settings: {
        Args: { p_center: string }
        Returns: Json
      }
      set_center_ai_limits: {
        Args: { p_center: string; p_plan: string | null; p_per_day: number | null; p_per_month: number | null; p_budget_usd: number | null; p_no_budget_cap: boolean; p_auto_release_allowed: boolean }
        Returns: undefined
      }
      set_ai_limit_defaults: {
        Args: { p_default_plan: string | null; p_reserve_usd_per_item: number | null; p_max_attempts: number; p_audio_days: number | null; p_text_days: number | null; p_written_minutes: number; p_spoken_minutes: number }
        Returns: undefined
      }
      set_ai_plan: {
        Args: { p_code: string; p_name: string; p_per_day: number; p_per_month: number; p_budget_usd: number | null; p_no_budget_cap: boolean }
        Returns: undefined
      }
      set_ai_model_price: {
        Args: { p_model: string; p_effective_from: string | null; p_input: number; p_output: number; p_reasoning: number | null; p_audio: number | null; p_source: string | null }
        Returns: undefined
      }
      set_assignment_weight: {
        Args: { p_assignment: string; p_objective_weight: number | null }
        Returns: undefined
      }
      assessment_stats: {
        Args: { p_center: string; p_from: string; p_to: string }
        Returns: Json
      }
      platform_ai_usage: {
        Args: { p_from: string; p_to: string }
        Returns: Json
      }
      speaking_audio_due: {
        Args: { p_limit?: number }
        Returns: { submission_id: string; paths: string[] }[]
      }
      speaking_audio_purged: {
        Args: { p_submission: string; p_paths: string[] }
        Returns: undefined
      }
      accept_invite: { Args: { p_code: string }; Returns: string }
      record_expense: { Args: { p_center: string; p_spent_on: string; p_category: string; p_amount: number; p_description: string; p_corrects?: string }; Returns: string }
      void_expense: { Args: { p_expense: string; p_reason: string }; Returns: undefined }
      cash_operating_result: { Args: { p_center: string; p_from: string; p_to: string }; Returns: Json }
      set_pay_rule: { Args: { p_center: string; p_member: string; p_kind: "none" | "fixed" | "per_lesson" | "per_student" | "fee_share"; p_starts_on: string; p_base?: number; p_rate?: number; p_percent?: number; p_student_count?: "on_first" | "by_days" | "by_lessons"; p_note?: string; p_group?: string }; Returns: string }
      add_pay_adjustment: { Args: { p_center: string; p_member: string; p_month: string; p_amount: number; p_reason: string }; Returns: string }
      void_pay_adjustment: { Args: { p_adjustment: string; p_reason: string }; Returns: undefined }
      payroll_month: { Args: { p_center: string; p_month: string }; Returns: Json }
      approve_payroll: { Args: { p_center: string; p_month: string }; Returns: number }
      set_payroll_enabled: { Args: { p_center: string; p_on: boolean }; Returns: undefined }
      set_billing_plan: { Args: { p_enrollment: string; p_mode: "monthly" | "package" | "course"; p_price: number; p_reason: string; p_package_lessons?: number; p_instalments?: number; p_start?: string }; Returns: Json }
      package_balance: { Args: { p_enrollment: string }; Returns: { used: number; covered: number; lessons_left: number }[] }
      save_discount_rule: { Args: { p_center: string; p_name: string; p_percent: number; p_reason?: "sibling" | "scholarship" | "loyalty" | "price_change" | "correction" | "other"; p_rule?: string; p_active?: boolean }; Returns: string }
      student_siblings: { Args: { p_student: string }; Returns: { student_id: string; full_name: string; status: string; discount_percent: number | null }[] }
      import_groups: { Args: { p_center: string; p_rows: Json }; Returns: { row_no: number; group_id: string; error: string | null }[] }
      set_mock_exam: { Args: { p_session: string; p_exam: string }; Returns: undefined }
      set_weekly_report: { Args: { p_center: string; p_on: boolean }; Returns: undefined }
      student_streak: { Args: { p_student: string }; Returns: Json }
      coins_expiring: { Args: { p_student: string }; Returns: Json }
      set_coin_rules: { Args: { p_center: string; p_enabled: boolean; p_rules: Json }; Returns: undefined }
      chat_list: { Args: { p_search?: string | null }; Returns: { thread_id: string; kind: string; title: string; announcements_only: boolean; last_message_at: string | null; preview: string | null; unread: number }[] }
      chat_unread: { Args: Record<PropertyKey, never>; Returns: number }
      chat_open: { Args: { p_thread: string; p_before?: number | null; p_limit?: number }; Returns: Json }
      chat_send: { Args: { p_thread: string; p_body: string }; Returns: string }
      chat_mark_read: { Args: { p_thread: string; p_seq?: number | null }; Returns: undefined }
      chat_delete: { Args: { p_message: string }; Returns: undefined }
      chat_set_announcements: { Args: { p_thread: string; p_on: boolean }; Returns: undefined }
      add_student_comment: { Args: { p_student: string; p_body: string }; Returns: number }
      staff_activity: { Args: { p_center: string; p_mentor?: string | null; p_days?: number }; Returns: { at: string; member_id: string; member_name: string; kind: string; detail: string | null; student: string | null; group_name: string | null; score: number | null }[] }
      send_announcement: { Args: { p_center: string; p_group: string | null; p_body: string }; Returns: number }
      save_lead_form: { Args: { p_center: string; p_enabled: boolean; p_with_test: boolean }; Returns: undefined }
      lead_form_open: { Args: { p_slug: string }; Returns: { name: string; with_test: boolean; questions: { id: number; prompt: string; options: string[] }[] } | null }
      lead_form_submit: { Args: { p_slug: string; p_full_name: string; p_phone: string; p_source?: string; p_comment?: string; p_ip_hash?: string }; Returns: string }
      lead_form_finish: { Args: { p_entry: string; p_answers: Json }; Returns: { correct: number; total: number; level: string } }
      save_learning_unit: { Args: { p_group: string; p_unit: string | null; p_title: string; p_note?: string | null }; Returns: string }
      publish_learning_unit: { Args: { p_unit: string; p_publish: boolean }; Returns: undefined }
      move_learning_unit: { Args: { p_unit: string; p_up: boolean }; Returns: undefined }
      delete_learning_unit: { Args: { p_unit: string }; Returns: string[] }
      copy_learning_unit: { Args: { p_unit: string; p_group: string }; Returns: string }
      save_learning_material: { Args: { p_unit: string | null; p_material: string | null; p_kind: string | null; p_title: string; p_url?: string | null; p_body?: string | null; p_library_item?: string | null; p_file_path?: string | null; p_file_name?: string | null }; Returns: string }
      move_learning_material: { Args: { p_material: string; p_up: boolean }; Returns: undefined }
      delete_learning_material: { Args: { p_material: string }; Returns: string[] }
      set_material_done: { Args: { p_material: string; p_done: boolean }; Returns: undefined }
      group_material_progress: { Args: { p_group: string }; Returns: Json }
      material_counts: { Args: { p_student: string }; Returns: { done: number; total: number }[] }
      set_group_live_link: { Args: { p_group: string; p_url: string | null }; Returns: undefined }
      set_lesson_live_link: { Args: { p_lesson: string; p_mode: string; p_url?: string | null }; Returns: undefined }
      my_live_lessons: { Args: { [_ in never]: never }; Returns: { lesson_id: string; group_name: string; starts_at: string; ends_at: string; opens_at: string }[] }
      join_lesson: { Args: { p_lesson: string }; Returns: string | null }
      give_coins: { Args: { p_student: string; p_amount: number; p_note: string }; Returns: string }
      reverse_coins: { Args: { p_entry: string; p_note: string }; Returns: string }
      set_coin_adjuster: { Args: { p_membership: string; p_allowed: boolean; p_reason: string }; Returns: undefined }
      save_shop_item: { Args: { p_center: string; p_item?: string; p_name: string; p_price: number; p_stock?: number; p_description?: string; p_active?: boolean; p_fee_percent?: number }; Returns: string }
      request_prize: { Args: { p_item: string }; Returns: string }
      decide_prize: { Args: { p_redemption: string; p_approve: boolean; p_note?: string }; Returns: undefined }
      end_enrollment: { Args: { p_enrollment: string; p_last_day: string; p_reason?: string; p_note?: string; p_status?: string }; Returns: Json }
      payme_rpc: { Args: { p_center: string; p_method: string; p_params: Json }; Returns: Json }
      payme_route_config: { Args: { p_center: string }; Returns: { key_cipher: string; test_mode: boolean }[] }
      payme_change_key: { Args: { p_center: string; p_key_cipher: string }; Returns: undefined }
      payme_settings: { Args: { p_center: string }; Returns: Json }
      set_payme_settings: { Args: { p_center: string; p_merchant_id: string; p_key_cipher: string | null; p_test_mode: boolean; p_ikpu?: string | null; p_package_code?: string | null; p_vat_percent?: number }; Returns: undefined }
      set_payme_enabled: { Args: { p_center: string; p_on: boolean }; Returns: undefined }
      payme_invoice_link: { Args: { p_invoice: string }; Returns: Json }
      payme_enabled: { Args: { p_center: string }; Returns: boolean }
      group_economics: { Args: { p_center: string; p_from: string; p_to: string }; Returns: Json }
      retention_report: { Args: { p_center: string; p_from: string; p_to: string }; Returns: Json }
      students_at_risk: { Args: { p_center: string }; Returns: { student_id: string; full_name: string; group_id: string; group_name: string; signals: string[]; absent_run: number; attended: number; marked: number; hw_missed: number; hw_due: number; overdue_balance: number | null; overdue_days: number | null; mock_from: number | null; mock_to: number | null; mock_exam: string | null }[] }
      group_coin_ranking: { Args: { p_group: string; p_month?: string }; Returns: { student_id: string | null; name: string; earned: number; rank: number; is_me: boolean }[] }
      set_package_rules: { Args: { p_center: string; p_counting: "held" | "held_except_excused" | "attended"; p_notice: number }; Returns: undefined }
      telegram_queue_health: { Args: { p_center: string }; Returns: Json }
      issue_telegram_link: { Args: { p_guardian: string }; Returns: { token: string; expires_at: string; membership_id: string }[] }
      attach_guardian_to_parent: { Args: { p_guardian: string; p_parent: string }; Returns: undefined }
      revoke_telegram_link: { Args: { p_membership: string }; Returns: number }
      update_student: { Args: { p_student: string; p_full_name: string; p_phone: string; p_email: string; p_date_of_birth: string | null; p_branch: string | null; p_notes: string }; Returns: undefined }
      save_guardian: { Args: { p_student: string; p_guardian: string | null; p_full_name: string; p_phone: string; p_relationship: string; p_is_primary: boolean }; Returns: string }
      transfer_student: { Args: { p_enrollment: string; p_to_group: string; p_date: string; p_keep_fee: boolean }; Returns: string }
      update_group: { Args: { p_group: string; p_name: string; p_mentor: string | null; p_room_name: string; p_capacity: number | null }; Returns: undefined }
      update_group_schedule: { Args: { p_group: string; p_weekdays: number[]; p_start_time: string; p_end_time: string; p_from: string }; Returns: number }
      cancel_lesson: { Args: { p_lesson: string; p_reason: string }; Returns: undefined }
      move_lesson: { Args: { p_lesson: string; p_starts_at: string; p_ends_at: string }; Returns: undefined }
      mentor_kpis: { Args: { p_center: string; p_from: string; p_to: string }; Returns: Json }
      update_center_settings: { Args: { p_center: string; p_name: string; p_phone: string; p_address: string; p_timezone: string }; Returns: undefined }
      approve_assignment: { Args: { p_assignment: string }; Returns: undefined }
      assign_homework: {
        Args: { p_assignment: string; p_due_at: string; p_group: string }
        Returns: string
      }
      create_center: {
        Args: { p_name: string; p_owner_name: string; p_slug: string }
        Returns: string
      }
      create_group: {
        Args: {
          p_branch: string
          p_capacity?: number
          p_center: string
          p_course: string
          p_end_time?: string
          p_mentor?: string
          p_name: string
          p_room_name?: string
          p_start_date?: string
          p_start_time?: string
          p_weekdays?: number[]
        }
        Returns: string
      }
      create_student: {
        Args: {
          p_branch?: string
          p_center: string
          p_date_of_birth?: string
          p_discount_percent?: number
          p_due_day?: number
          p_email?: string
          p_full_name: string
          p_group?: string
          p_monthly_fee?: number
          p_parent_name?: string
          p_parent_phone?: string
          p_parent_relationship?: string
          p_phone?: string
        }
        Returns: string
      }
      credit_invoice: {
        Args: {
          p_amount: number
          p_invoice: string
          p_note?: string
          p_reason: Database["public"]["Enums"]["credit_reason"]
        }
        Returns: string
      }
      undo_invoice_credit: {
        Args: { p_credit: string; p_note: string }
        Returns: string
      }
      change_enrollment_fee: {
        Args: {
          p_discount_percent: number
          p_enrollment: string
          p_monthly_fee: number
          p_note?: string
          p_reason: Database["public"]["Enums"]["fee_change_reason"]
          p_reprice_current?: boolean
        }
        Returns: { change_id: string; repriced: number }[]
      }
      enroll_student: {
        Args: {
          p_discount_percent?: number
          p_due_day?: number
          p_group: string
          p_monthly_fee?: number
          p_start_date?: string
          p_student: string
        }
        Returns: string
      }
      generate_invoices: {
        Args: { p_center: string; p_period: string }
        Returns: number
      }
      assign_library_item: {
        Args: { p_center: string; p_due_at: string; p_group: string; p_instructions?: string; p_item: string; p_students?: string[] }
        Returns: string
      }
      assign_library_test: { Args: { p_center: string; p_test: string; p_section: string | null; p_group: string; p_due_at: string; p_instructions?: string; p_students?: string[] }; Returns: string }
      assign_library_set: { Args: { p_center: string; p_set: string; p_group: string; p_due_at: string; p_instructions?: string; p_students?: string[] }; Returns: string }
      library_set_key: { Args: { p_center: string; p_set: string }; Returns: Json }
      set_library_set_status: { Args: { p_id: string; p_status: string }; Returns: undefined }
      delete_library_set: { Args: { p_id: string }; Returns: undefined }
      homework_test_results: { Args: { p_homework: string }; Returns: Json }
      set_homework: { Args: { p_assignment: string; p_group: string; p_due_at: string; p_note?: string; p_students?: string[] }; Returns: string }
      change_homework: { Args: { p_homework: string; p_due_at: string; p_note?: string }; Returns: undefined }
      withdraw_homework: { Args: { p_homework: string; p_reason?: string }; Returns: undefined }
      release_homework_answers: { Args: { p_homework: string; p_what: string; p_show?: boolean }; Returns: undefined }
      homework_answer_state: { Args: { p_homework: string }; Returns: Json }
      return_submission: { Args: { p_submission: string; p_note: string }; Returns: undefined }
      update_custom_assignment: { Args: { p_assignment: string; p_title: string; p_skill: Database["public"]["Enums"]["skill"]; p_level: Database["public"]["Enums"]["cefr_level"]; p_passage: string; p_questions: Json; p_answers: Json; p_groups?: Json; p_audio_url?: string; p_audio_path?: string; p_course?: string; p_revision?: number; p_files?: Json; p_mixed?: boolean; p_transcript?: string }; Returns: string }
      archive_assignment: { Args: { p_assignment: string; p_archived?: boolean }; Returns: undefined }
      save_assignment_draft: { Args: { p_center: string; p_id: string | null; p_source: Database["public"]["Enums"]["assignment_source"]; p_body: Json }; Returns: string }
      delete_assignment_draft: { Args: { p_id: string }; Returns: undefined }
      my_homework_result: { Args: { p_homework: string }; Returns: Json }
      submission_marks: { Args: { p_submission: string }; Returns: Json }
      set_mock_tests: { Args: { p_listening?: string | null; p_reading?: string | null; p_session: string }; Returns: undefined }
      close_expired_attempts: { Args: { p_session: string }; Returns: number }
      release_mock_results: { Args: { p_session: string; p_students?: string[] }; Returns: number }
      record_mock_incident: { Args: { p_kind: string; p_note: string; p_session: string; p_student: string | null }; Returns: string }
      set_mock_attendance: { Args: { p_absent: boolean; p_session: string; p_student: string }; Returns: undefined }
      set_active_membership: {
        Args: { p_membership: string }
        Returns: { center_id: string; membership_id: string; role: Database["public"]["Enums"]["member_role"] }[]
      }
      my_online_mocks: { Args: never; Returns: Json }
      start_mock_module: { Args: { p_session: string; p_skill: Database["public"]["Enums"]["skill"] }; Returns: Json }
      save_mock_answers: { Args: { p_answers: Json; p_attempt: string }; Returns: undefined }
      submit_mock_module: { Args: { p_answers?: Json; p_attempt: string }; Returns: undefined }
      report_mock_focus: { Args: { p_attempt: string }; Returns: undefined }
      leave_mock_module: { Args: { p_attempt: string; p_reason: string }; Returns: undefined }
      mark_my_notifications_read: { Args: { p_center: string }; Returns: undefined }
      am_platform_admin: { Args: never; Returns: boolean }
      claim_admin_ai_request: { Args: { p_kind: string; p_model?: string; p_max_input?: number; p_max_output?: number; p_cost_reported?: boolean }; Returns: number }
      set_platform_ai_budget: { Args: { p_budget_usd: number }; Returns: undefined }
      platform_save_plan: { Args: { p_code: string; p_name: string; p_monthly_price: number; p_student_limit: number | null; p_ai_plan: string; p_active: boolean }; Returns: undefined }
      platform_set_subscription: { Args: { p_center: string; p_plan: string; p_trial: boolean; p_period_start: string | null; p_period_end: string; p_note?: string | null }; Returns: undefined }
      platform_set_library_access: { Args: { p_center: string; p_open: boolean }; Returns: undefined }
      library_item_key: { Args: { p_center: string; p_item: string }; Returns: Json }
      platform_remove_subscription: { Args: { p_center: string }; Returns: undefined }
      platform_record_subscription_payment: { Args: { p_center: string; p_amount: number; p_months: number; p_paid_on: string; p_note?: string | null }; Returns: string }
      platform_correct_subscription_payment: { Args: { p_payment: string; p_reason: string }; Returns: string }
      platform_centers: { Args: never; Returns: Json }
      subscription_view: { Args: { p_center: string }; Returns: Json }
      onboarding_status: { Args: { p_center: string }; Returns: Json }
      dismiss_onboarding: { Args: { p_center: string }; Returns: undefined }
      platform_create_demo: { Args: { p_name?: string | null }; Returns: string }
      platform_reset_demo: { Args: { p_center: string }; Returns: undefined }
      platform_delete_demo: { Args: { p_center: string }; Returns: undefined }
      platform_ai_costs: { Args: never; Returns: Json }
      ai_total: { Args: never; Returns: Json }
      set_ai_total: { Args: { p_cap_usd: number; p_period: string; p_library_on?: boolean }; Returns: undefined }
      speaking_ai_on: { Args: never; Returns: boolean }
      homework_ai: { Args: { p_homework: string }; Returns: Json }
      platform_ai_beta: { Args: never; Returns: Json }
      platform_storage_cleanup: { Args: never; Returns: Json }
      set_storage_cleanup: { Args: { p_on: boolean }; Returns: undefined }
      platform_ai_agreement: { Args: never; Returns: Json }
      ai_calibration_export: { Args: { p_version: string }; Returns: Json }
      record_ai_quality_check: { Args: { p: Json }; Returns: Json }
      accept_ai_quality_check: { Args: { p_id: number; p_note: string }; Returns: undefined }
      set_ai_beta: { Args: { p_version: string; p_on: boolean; p_reason: string }; Returns: number }
      set_ai_beta_center: { Args: { p_center: string; p_scopes: string[]; p_privacy_on: string | null; p_privacy_note: string | null }; Returns: number }
      set_speaking_ai: { Args: { p_on: boolean; p_reason: string }; Returns: number }
      set_ai_followups: { Args: { p_on: boolean; p_reason: string }; Returns: undefined }
      claim_followup: { Args: { p_submission: string; p_question: string; p_model: string; p_max_output: number }; Returns: Json }
      save_followup: { Args: { p_request: number; p_prompt: string }; Returns: boolean }
      use_spare_question: { Args: { p_homework: string; p_question: string }; Returns: undefined }
      add_ai_other_spend: { Args: { p_usd: number; p_note: string }; Returns: undefined }
      claim_ai_once: { Args: { p_center: string | null; p_kind: string; p_fingerprint: string; p_attempt: string; p_model: string; p_max_input: number; p_max_output: number; p_cost_reported?: boolean; p_fresh?: boolean }; Returns: Json }
      claim_calibration_ai: { Args: { p_model: string; p_max_input: number; p_max_output: number; p_max_audio?: number }; Returns: number }
      finish_ai_once: { Args: { p_id: number; p_result?: Json }; Returns: undefined }
      note_ai_ref: { Args: { p_id: number; p_ref: string }; Returns: undefined }
      ai_unknown_costs: { Args: { p_limit?: number }; Returns: { id: number; ref: string }[] }
      reconcile_ai_cost: { Args: { p_id: number; p_cost_usd: number }; Returns: boolean }
      record_ai_bill: { Args: { p_provider: string; p_month_usd: number; p_limit_usd: number | null }; Returns: undefined }
      assessment_call_start: {
        Args: { p_job: string; p_token: string; p_question: string; p_model: string; p_max_input: number; p_max_output: number; p_cost_reported?: boolean; p_max_audio?: number }
        Returns: Json
      }
      new_library_test: {
        Args: { p_level?: Database["public"]["Enums"]["cefr_level"]; p_skill: Database["public"]["Enums"]["skill"]; p_title: string }
        Returns: string
      }
      save_library_test: {
        Args: {
          p_answers: Json
          p_id: string
          p_level: Database["public"]["Enums"]["cefr_level"] | null
          p_sections: Json
          p_skill: Database["public"]["Enums"]["skill"]
          p_title: string
          p_transcripts?: Json
          p_course?: string
        }
        Returns: string
      }
      set_library_test_status: { Args: { p_id: string; p_status: string }; Returns: undefined }
      delete_library_test: { Args: { p_id: string }; Returns: undefined }
      claim_ai_request: { Args: { p_center: string; p_kind: string; p_model?: string; p_max_input?: number; p_max_output?: number; p_cost_reported?: boolean }; Returns: number }
      finish_ai_request: {
        Args: { p_completion: number; p_cost: number; p_id: number; p_model: string; p_ok: boolean; p_prompt: number }
        Returns: undefined
      }
      start_exam: { Args: { p_homework: string }; Returns: Json }
      save_exam: { Args: { p_answers?: Json; p_homework: string; p_submit?: boolean }; Returns: Json }
      child_exam_results: { Args: { p_student: string }; Returns: Json }
      create_custom_assignment: {
        Args: {
          p_exam?: string
          p_course?: string
          p_files?: Json
          p_mixed?: boolean
          p_transcript?: string
          p_answers: Json
          p_audio_path?: string
          p_audio_url?: string
          p_groups?: Json
          p_center: string
          p_level: Database["public"]["Enums"]["cefr_level"]
          p_passage: string
          p_questions: Json
          p_skill: Database["public"]["Enums"]["skill"]
          p_source: Database["public"]["Enums"]["assignment_source"]
          p_title: string
        }
        Returns: string
      }
      assign_assignment: {
        Args: { p_assignment: string; p_due_at: string; p_group: string; p_note?: string }
        Returns: string
      }
      create_mock_session: {
        Args: {
          p_center: string
          p_examiner?: string
          p_group: string
          p_modules?: Database["public"]["Enums"]["skill"][]
          p_name: string
          p_room?: string
          p_scheduled_at: string
          p_version?: string
        }
        Returns: string
      }
      save_mock_results: {
        Args: { p_records: Json; p_session: string }
        Returns: number
      }
      group_mentor_name: { Args: { p_group: string }; Returns: string }
      create_lead: {
        Args: {
          p_center: string
          p_full_name: string
          p_phone?: string
          p_source?: Database["public"]["Enums"]["lead_source"]
          p_contact_name?: string
          p_source_note?: string
          p_course?: string
          p_branch?: string
          p_level?: string
          p_next_follow_up?: string
          p_note?: string
          p_allow_duplicate?: boolean
        }
        Returns: string
      }
      move_lead: {
        Args: {
          p_lead: string
          p_stage: Database["public"]["Enums"]["lead_stage"]
          p_note?: string
          p_lost_reason?: Database["public"]["Enums"]["lead_lost_reason"]
          p_next_follow_up?: string
        }
        Returns: undefined
      }
      add_lead_note: {
        Args: { p_lead: string; p_note: string; p_next_follow_up?: string }
        Returns: undefined
      }
      book_trial: {
        Args: { p_lead: string; p_lesson: string }
        Returns: undefined
      }
      convert_lead: {
        Args: {
          p_lead: string
          p_group: string
          p_monthly_fee?: number
          p_discount_percent?: number
          p_due_day?: number
          p_parent_relationship?: string
          p_start?: string
        }
        Returns: string
      }
      import_students: {
        Args: { p_center: string; p_rows: Json; p_this_month?: string }
        Returns: { row_no: number; student_id: string | null; error: string | null }[]
      }
      generate_lessons: {
        Args: { p_from: string; p_group: string; p_to: string }
        Returns: number
      }
      invite_codes: {
        Args: { p_center: string }
        Returns: {
          invite_code: string
          membership_id: string
        }[]
      }
      invite_member: {
        Args: {
          p_branch?: string
          p_center: string
          p_email?: string
          p_full_name: string
          p_guardian?: string
          p_phone?: string
          p_role: Database["public"]["Enums"]["member_role"]
          p_student?: string
        }
        Returns: {
          invite_code: string
          membership_id: string
        }[]
      }
      invite_preview: {
        Args: { p_code: string }
        Returns: {
          center_name: string
          email: string
          full_name: string
          role: Database["public"]["Enums"]["member_role"]
        }[]
      }
      mark_attendance: {
        Args: { p_lesson: string; p_records: Json }
        Returns: number
      }
      reissue_invite: { Args: { p_membership: string }; Returns: string }
      start_password_reset: { Args: { p_student: string; p_checked_by: string }; Returns: { reset_id: string; expires_at: string }[] }
      send_password_reset: { Args: { p_reset: string }; Returns: { code: string; chat_id: number }[] }
      cancel_password_reset: { Args: { p_reset: string }; Returns: undefined }
      login_attempt_start: { Args: { p_account: string; p_client: string | null }; Returns: string | null }
      login_attempt_end: { Args: { p_id: string; p_result: string }; Returns: undefined }
      my_recovery: { Args: Record<string, never>; Returns: Json }
      start_recovery_connect: { Args: { p_user: string }; Returns: string }
      claim_password_reset: { Args: { p_code: string; p_phone: string }; Returns: { reset_id: string; user_id: string }[] }
      finish_password_reset: { Args: { p_reset: string; p_done: boolean }; Returns: undefined }
      my_login_state: { Args: Record<string, never>; Returns: Json }
      prepare_student_logins: { Args: { p_center: string; p_students: string[]; p_request: string }; Returns: { student_id: string; login_id: string | null; login: string | null; problem: string | null }[] }
      confirm_student_logins: { Args: { p_center: string; p_request: string; p_students: string[] }; Returns: number }
      student_login_account: { Args: { p_login: string }; Returns: string | null }
      finish_student_login: { Args: { p_login: string; p_user: string; p_request: string }; Returns: undefined }
      start_login_replacement: { Args: { p_student: string; p_checked_by: string; p_telegram_lost: boolean }; Returns: { user_id: string; login: string; request_key: string }[] }
      finish_login_replacement: { Args: { p_user: string; p_request: string }; Returns: undefined }
      start_first_password: { Args: { p_user: string }; Returns: string | null }
      finish_first_password: { Args: { p_user: string; p_key: string; p_done: boolean; p_keep?: string }; Returns: boolean }
      practice_library_item: { Args: { p_item: string; p_answers: Json }; Returns: Json }
      my_practice_blocked: { Args: Record<string, never>; Returns: string[] }
      center_report: { Args: { p_center: string; p_from: string; p_to: string }; Returns: Json }
      remind_payment: { Args: { p_invoice: string }; Returns: number }
      enqueue_audio_job: {
        Args: {
          p_center: string | null; p_purpose: string; p_provider: string; p_bucket: string; p_path: string; p_idempotency_key: string; p_token_hash: string
          p_draft_key: string; p_script_hash: string; p_answers_expected?: number
        }
        Returns: Json
      }
      audio_job_update: {
        Args: {
          p_job: string; p_token_hash: string; p_attempt: number; p_status: string; p_progress: number
          p_segments_done?: number | null; p_segments_total?: number | null; p_seconds?: number | null; p_qa?: Json | null; p_error?: string | null
        }
        Returns: Json
      }
      review_audio_job: { Args: { p_job: string; p_approve: boolean }; Returns: string }
      retry_audio_job: { Args: { p_job: string; p_token_hash: string; p_path: string }; Returns: number }
      attach_audio_job: { Args: { p_job: string }; Returns: string }
      dismiss_audio_job: { Args: { p_job: string }; Returns: undefined }
      claim_audio_segment: {
        Args: { p_center: string | null; p_hash: string; p_provider: string; p_model: string; p_voice: string; p_text_bytes: number }
        Returns: Json
      }
      finish_audio_segment: { Args: { p_center: string | null; p_hash: string; p_audio_bytes: number }; Returns: string }
      release_audio_segment: { Args: { p_center: string | null; p_hash: string }; Returns: undefined }
      import_library_batch: { Args: { p_batch: string; p_items: Json; p_dry_run?: boolean; p_errors?: Json; p_accept_similar?: boolean }; Returns: Json }
      library_review_state: { Args: { p_external_id: string }; Returns: Json }
      review_library_import: { Args: { p_external_id: string; p_fingerprint: string; p_note?: string | null }; Returns: undefined }
      set_library_article_status: { Args: { p_id: string; p_status: string }; Returns: undefined }
      delete_library_article: { Args: { p_id: string }; Returns: undefined }
      save_library_podcast: {
        Args: {
          p_answers: Json
          p_audio_path: string | null
          p_audio_url: string | null
          p_description: string
          p_id: string | null
          p_level_max: Database["public"]["Enums"]["cefr_level"]
          p_level_min: Database["public"]["Enums"]["cefr_level"]
          p_questions: Json
          p_seconds: number
          p_title: string
          p_topics: string[]
          p_transcript: Json
          p_vocabulary: Json
        }
        Returns: string
      }
      set_library_podcast_status: { Args: { p_id: string; p_status: string }; Returns: undefined }
      delete_library_podcast: { Args: { p_id: string }; Returns: undefined }
      record_payment: {
        Args: {
          p_amount: number
          p_invoice: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_paid_at?: string
          p_provider_txn_id?: string
        }
        Returns: {
          payment_id: string
          receipt_no: string
        }[]
      }
      refund_payment: {
        Args: { p_amount: number; p_payment: string; p_reason: string }
        Returns: {
          payment_id: string
          receipt_no: string
        }[]
      }
      review_submission: {
        Args: { p_band?: number; p_feedback: string; p_score: number; p_submission: string; p_items?: Json }
        Returns: undefined
      }
      save_submission: {
        Args: { p_answers: Json; p_homework: string; p_submit?: boolean; p_revision?: number }
        Returns: Database["public"]["Enums"]["submission_status"]
      }
      set_auto_billing: {
        Args: { p_center: string; p_on: boolean }
        Returns: undefined
      }
      set_member_status: {
        Args: {
          p_membership: string
          p_status: Database["public"]["Enums"]["member_status"]
        }
        Returns: undefined
      }
      void_invoice:
        | { Args: { p_invoice: string }; Returns: undefined }
        | { Args: { p_invoice: string; p_reason: string }; Returns: undefined }
    }
    Enums: {
      assessment_job_status: "pending" | "processing" | "completed" | "failed" | "cancelled"
      assessment_policy: "mentor_approval" | "auto_release"
      assessment_release_kind: "auto" | "approved" | "override" | "manual"
      activity_type:
        | "enrollment"
        | "attendance"
        | "payment"
        | "homework"
        | "mock"
        | "note"
      assignment_source: "library" | "upload" | "ai"
      assignment_status: "draft" | "pending_approval" | "approved" | "archived"
      attendance_status: "present" | "late" | "absent" | "excused"
      cefr_level: "A1" | "A2" | "B1" | "B2" | "C1" | "C2"
      enrollment_status: "active" | "paused" | "completed" | "dropped"
      credit_reason: "cancelled_lessons" | "promotion" | "goodwill" | "correction" | "other"
      fee_change_reason: "sibling" | "scholarship" | "loyalty" | "price_change" | "correction" | "other"
      lead_lost_reason: "price" | "schedule" | "chose_competitor" | "no_answer" | "not_ready" | "other"
      lead_source: "instagram" | "telegram" | "referral" | "walk_in" | "website" | "other"
      lead_stage: "new" | "contacted" | "trial_booked" | "trial_attended" | "enrolled" | "lost"
      invoice_status: "open" | "void"
      lesson_status: "scheduled" | "held" | "cancelled"
      member_role:
        | "owner"
        | "admin"
        | "academic_manager"
        | "mentor"
        | "student"
        | "parent"
      member_status: "invited" | "active" | "suspended"
      mock_result_status: "pending" | "in_progress" | "completed" | "absent"
      mock_status: "scheduled" | "in_progress" | "completed" | "cancelled"
      notification_channel: "in_app" | "sms" | "telegram" | "push"
      notification_status: "queued" | "sent" | "failed"
      payment_kind: "payment" | "refund"
      payment_method:
        | "cash"
        | "card"
        | "bank_transfer"
        | "click"
        | "payme"
        | "uzum"
      record_status: "active" | "archived"
      skill:
        | "reading"
        | "listening"
        | "writing"
        | "speaking"
        | "vocabulary"
        | "grammar"
      student_status: "lead" | "active" | "paused" | "graduated" | "left"
      submission_status:
        | "not_started"
        | "in_progress"
        | "submitted"
        | "reviewed"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      assessment_job_status: ["pending", "processing", "completed", "failed", "cancelled"],
      assessment_policy: ["mentor_approval", "auto_release"],
      assessment_release_kind: ["auto", "approved", "override", "manual"],
      activity_type: [
        "enrollment",
        "attendance",
        "payment",
        "homework",
        "mock",
        "note",
      ],
      assignment_source: ["library", "upload", "ai"],
      assignment_status: ["draft", "pending_approval", "approved", "archived"],
      attendance_status: ["present", "late", "absent", "excused"],
      cefr_level: ["A1", "A2", "B1", "B2", "C1", "C2"],
      enrollment_status: ["active", "paused", "completed", "dropped"],
      credit_reason: ["cancelled_lessons", "promotion", "goodwill", "correction", "other"],
      fee_change_reason: ["sibling", "scholarship", "loyalty", "price_change", "correction", "other"],
      lead_lost_reason: ["price", "schedule", "chose_competitor", "no_answer", "not_ready", "other"],
      lead_source: ["instagram", "telegram", "referral", "walk_in", "website", "other"],
      lead_stage: ["new", "contacted", "trial_booked", "trial_attended", "enrolled", "lost"],
      invoice_status: ["open", "void"],
      lesson_status: ["scheduled", "held", "cancelled"],
      member_role: [
        "owner",
        "admin",
        "academic_manager",
        "mentor",
        "student",
        "parent",
      ],
      member_status: ["invited", "active", "suspended"],
      mock_result_status: ["pending", "in_progress", "completed", "absent"],
      mock_status: ["scheduled", "in_progress", "completed", "cancelled"],
      notification_channel: ["in_app", "sms", "telegram", "push"],
      notification_status: ["queued", "sent", "failed"],
      payment_kind: ["payment", "refund"],
      payment_method: [
        "cash",
        "card",
        "bank_transfer",
        "click",
        "payme",
        "uzum",
      ],
      record_status: ["active", "archived"],
      skill: [
        "reading",
        "listening",
        "writing",
        "speaking",
        "vocabulary",
        "grammar",
      ],
      student_status: ["lead", "active", "paused", "graduated", "left"],
      submission_status: [
        "not_started",
        "in_progress",
        "submitted",
        "reviewed",
      ],
    },
  },
} as const

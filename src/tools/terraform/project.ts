import type { Preset } from "../kit/types";
import { apply, emptyState, type RealObject, type State, type World } from "./model";
import { RESOURCES } from "./provider";

export interface Outside {
  readonly address: string;
  readonly kind: "edit" | "delete";
}

export interface TerraformPreset extends Preset {
  readonly files: { readonly "main.tf": string };
  readonly before?: string;
  readonly outside?: readonly Outside[];
  readonly unmanaged?: readonly RealObject[];
}

export const VPC: RealObject = {
  id: "vpc-0c4b2a17e9d3f5a81",
  type: "aws_vpc",
  attrs: { id: "vpc-0c4b2a17e9d3f5a81", arn: "arn:aws:ec2:eu-central-1:123456789012:vpc/vpc-0c4b2a17e9d3f5a81", cidr_block: "10.20.0.0/16", default: false, tags: { Name: "main" } },
};

const ASSETS: RealObject = {
  id: "api-assets-prod",
  type: "aws_s3_bucket",
  attrs: { id: "api-assets-prod", bucket: "api-assets-prod", bucket_prefix: null, arn: "arn:aws:s3:::api-assets-prod", bucket_domain_name: "api-assets-prod.s3.amazonaws.com", force_destroy: false, tags: null },
};

const HEAD = `provider "aws" {
  region = "eu-central-1"
}

data "aws_vpc" "main" {
  tags = {
    Name = "main"
  }
}

resource "aws_security_group" "db" {
  name        = "api-db"
  description = "DESCRIPTION"
  vpc_id      = data.aws_vpc.main.id
}

resource "aws_db_parameter_group" "api" {
  name_prefix = "api-"
  family      = "postgresVERSION"

  parameter {
    name  = "log_min_duration_statement"
    value = "500"
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_db_instance" "api" {
  identifier                  = "api"
  engine                      = "postgres"
  engine_version              = "VERSION"
  instance_class              = "db.t4g.micro"
  allocated_storage           = STORAGE
  username                    = "api"
  manage_master_user_password = true
  parameter_group_name        = aws_db_parameter_group.api.name
  vpc_security_group_ids      = [aws_security_group.db.id]
}

resource "aws_s3_bucket" "uploads" {
  bucket = "BUCKET"

  tags = {
    service = "api"
  }

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [tags]
  }
}
`;

const LOGS = `
resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/api"
  retention_in_days = 30
}
`;

const OUTPUT = `
output "database_address" {
  value = aws_db_instance.api.address
}
`;

interface Options {
  description?: string;
  version?: string;
  storage?: number;
  bucket?: string;
  logs?: string;
  extra?: string;
}

function main(o: Options = {}): string {
  const head = HEAD.replace("DESCRIPTION", o.description ?? "Postgres for the api service")
    .replace(/VERSION/g, o.version ?? "17")
    .replace("STORAGE", String(o.storage ?? 20))
    .replace("BUCKET", o.bucket ?? "api-uploads-prod");
  return head + (o.logs ?? LOGS) + (o.extra ?? "") + OUTPUT;
}

export const BASE = main();

const EXPORTS = `
resource "aws_s3_bucket" "exports" {
  bucket = "api-exports-prod"
}
`;

const POLICY = `
resource "aws_s3_bucket" "exports" {
  bucket = "api-exports-prod"
}

data "aws_iam_policy_document" "exports" {
  statement {
    actions   = ["s3:GetObject", "s3:PutObject"]
    resources = ["\${aws_s3_bucket.exports.arn}/*"]
  }
}

resource "aws_iam_policy" "exports" {
  name   = "api-exports"
  policy = data.aws_iam_policy_document.exports.json
}
`;

const MOVED = `
resource "aws_cloudwatch_log_group" "service" {
  name              = "/ecs/api"
  retention_in_days = 30
}

moved {
  from = aws_cloudwatch_log_group.api
  to   = aws_cloudwatch_log_group.service
}
`;

const IMPORT = `
import {
  to = aws_s3_bucket.assets
  id = "api-assets-prod"
}

resource "aws_s3_bucket" "assets" {
  bucket = "api-assets-prod"
}

removed {
  from = aws_cloudwatch_log_group.api

  lifecycle {
    destroy = false
  }
}
`;

const at = (text: string): TerraformPreset["files"] => ({ "main.tf": text });

export const PRESETS = {
  base: { files: at(BASE) },
  drift: { files: at(BASE), outside: [{ address: "aws_db_instance.api", kind: "edit" }, { address: "aws_s3_bucket.uploads", kind: "edit" }] },
  changes: { files: at(main({ storage: 50, logs: "", extra: EXPORTS })) },
  replace: { files: at(main({ description: "Postgres access for the api service" })) },
  order: { files: at(main({ version: "18" })) },
  data: { files: at(main({ extra: POLICY })) },
  prevent: { files: at(main({ bucket: "api-uploads-production" })) },
  moved: { files: at(main({ logs: MOVED })) },
  import: { files: at(main({ logs: "", extra: IMPORT })), unmanaged: [ASSETS] },
} satisfies Record<string, TerraformPreset>;

export function editObject(world: World, state: State, address: string): World {
  const obj = state.resources.find((o) => o.address === address && o.mode === "managed");
  const edit = obj ? RESOURCES[obj.type]?.edit : undefined;
  if (!obj || !edit) return world;
  return {
    ...world,
    objects: world.objects.map((o) => (o.type === obj.type && o.id === obj.id ? { ...o, attrs: { ...o.attrs, [edit.attr]: edit.next(o.attrs[edit.attr] ?? null) } } : o)),
  };
}

export function seed(preset: TerraformPreset): { state: State; world: World } {
  const before = preset.before ?? BASE;
  let world: World = { objects: [VPC, ...(preset.unmanaged ?? [])], generation: 0 };
  const done = apply({ text: before, state: emptyState(), world });
  const state = done ? done.state : emptyState();
  world = done ? done.world : world;
  for (const ev of preset.outside ?? []) {
    if (ev.kind === "edit") world = editObject(world, state, ev.address);
    else {
      const obj = state.resources.find((o) => o.address === ev.address);
      if (obj) world = { ...world, objects: world.objects.filter((o) => !(o.type === obj.type && o.id === obj.id)) };
    }
  }
  return { state, world };
}

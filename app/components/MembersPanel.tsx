// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

import { Badge, Button, Dialog, Input, Select, Text, useKumoToastManager } from "@cloudflare/kumo";
import { PlusIcon, TrashIcon, UsersIcon } from "@phosphor-icons/react";
import { type FormEvent, useState } from "react";
import {
	useInviteMember,
	useMailbox,
	useMailboxMembers,
	useRemoveMember,
} from "~/queries/mailboxes";
import type { MailboxRole } from "~/types";

export default function MembersPanel({ mailboxId }: { mailboxId: string }) {
	const toastManager = useKumoToastManager();
	const { data: mailbox } = useMailbox(mailboxId);
	const { data: members = [] } = useMailboxMembers(mailboxId);
	const inviteMember = useInviteMember();
	const removeMember = useRemoveMember();

	const isOwner = mailbox?.role === "owner";
	const ownerCount = members.filter((m) => m.role === "owner").length;

	const [isInviteOpen, setIsInviteOpen] = useState(false);
	const [inviteEmail, setInviteEmail] = useState("");
	const [inviteRole, setInviteRole] = useState<MailboxRole>("member");
	const [inviteError, setInviteError] = useState<string | null>(null);
	const [isInviting, setIsInviting] = useState(false);

	const handleInvite = async (e: FormEvent) => {
		e.preventDefault();
		setInviteError(null);
		if (!inviteEmail.trim()) {
			setInviteError("Enter an email address");
			return;
		}
		setIsInviting(true);
		try {
			await inviteMember.mutateAsync({ mailboxId, email: inviteEmail.trim(), role: inviteRole });
			toastManager.add({ title: "Member invited" });
			setIsInviteOpen(false);
			setInviteEmail("");
			setInviteRole("member");
		} catch (err: unknown) {
			setInviteError((err instanceof Error ? err.message : null) || "Failed to invite member");
		} finally {
			setIsInviting(false);
		}
	};

	const handleRemove = async (email: string) => {
		try {
			await removeMember.mutateAsync({ mailboxId, email });
			toastManager.add({ title: "Member removed" });
		} catch (err: unknown) {
			toastManager.add({
				title: (err instanceof Error ? err.message : null) || "Failed to remove member",
				variant: "error",
			});
		}
	};

	return (
		<div className="rounded-lg border border-kumo-line bg-kumo-base p-5">
			<div className="flex items-center justify-between mb-4">
				<div className="flex items-center gap-2">
					<UsersIcon size={16} weight="duotone" className="text-kumo-subtle" />
					<span className="text-sm font-medium text-kumo-default">Members</span>
				</div>
				{isOwner && (
					<Button
						variant="secondary"
						size="xs"
						icon={<PlusIcon size={14} />}
						onClick={() => setIsInviteOpen(true)}
					>
						Invite member
					</Button>
				)}
			</div>
			<p className="text-xs text-kumo-subtle mb-3">
				{isOwner
					? "People with access to this mailbox. Only owners can invite or remove members."
					: "People with access to this mailbox. Only the owner can manage members."}
			</p>

			<div className="border border-kumo-line rounded-lg divide-y divide-kumo-line">
				{members.map((member) => {
					const isLastOwner = member.role === "owner" && ownerCount <= 1;
					return (
						<div key={member.email} className="flex items-center gap-2.5 px-3 py-2.5">
							<div className="min-w-0 flex-1">
								<span className="text-xs font-medium text-kumo-default truncate block">
									{member.email}
								</span>
							</div>
							<Badge variant={member.role === "owner" ? "primary" : "secondary"}>
								{member.role}
							</Badge>
							{isOwner && (
								<Button
									variant="ghost"
									shape="square"
									size="sm"
									icon={<TrashIcon size={14} />}
									aria-label={`Remove ${member.email}`}
									disabled={isLastOwner}
									onClick={() => handleRemove(member.email)}
								/>
							)}
						</div>
					);
				})}
			</div>

			<Dialog.Root open={isInviteOpen} onOpenChange={setIsInviteOpen}>
				<Dialog size="sm" className="p-6">
					<Dialog.Title className="text-base font-semibold mb-5">
						Invite member
					</Dialog.Title>
					<form onSubmit={handleInvite} className="space-y-4">
						{inviteError && (
							<Text variant="error" size="sm">
								{inviteError}
							</Text>
						)}
						<Input
							label="Email address"
							type="email"
							placeholder="colleague@example.com"
							size="sm"
							value={inviteEmail}
							onChange={(e) => setInviteEmail(e.target.value)}
							required
						/>
						<div>
							<span className="text-sm font-medium text-kumo-default mb-1.5 block">
								Role
							</span>
							<Select
								aria-label="Role"
								value={inviteRole}
								onValueChange={(value) => {
									if (value) setInviteRole(value as MailboxRole);
								}}
							>
								<Select.Option value="member">Member</Select.Option>
								<Select.Option value="owner">Owner</Select.Option>
							</Select>
						</div>
						<div className="flex justify-end gap-2 pt-2">
							<Dialog.Close
								render={(props) => (
									<Button {...props} variant="secondary" size="sm">
										Cancel
									</Button>
								)}
							/>
							<Button type="submit" variant="primary" size="sm" loading={isInviting}>
								Invite
							</Button>
						</div>
					</form>
				</Dialog>
			</Dialog.Root>
		</div>
	);
}
